import crypto from 'node:crypto';
import http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { roomStore } from './store.js';
import {
  ANIM_SET,
  MAX_PLAYERS,
  MIN_PLAYERS,
  OBSTACLE_NAMES,
  OBSTACLE_SET,
  ROOM_TTL_SECONDS,
  ROUND_TIME_LIMIT,
  TOTAL_ROUNDS,
  generateBaseObstacles,
  isFiniteInRange,
  resolveScenario,
  sanitizeCharacter,
  sanitizeNickname,
  sanitizeRoomCode,
  sanitizeScenarioChoice,
  validateObstaclePlacement,
  type CharacterId,
  type Obstacle,
  type ObstacleType,
  type PlayerAnimState,
  type ScenarioChoice,
  type ScenarioId,
} from './validation.js';

const PORT = Number(process.env.PORT || 4000);
const MAX_ROOMS = Math.max(1, Number(process.env.MAX_ROOMS || 100));
const MAX_MSG_BYTES = 1024;
const ALLOWED_ORIGIN = (process.env.ALLOWED_ORIGIN || '').trim();

const COUNTDOWN_MS = 3000;
const ROUND_LIMIT_MS = ROUND_TIME_LIMIT * 1000;
const ROUND_END_PAUSE_MS = 3500;
const PLACEMENT_LIMIT_MS = 25000;
const POS_BROADCAST_MS = 100; // 10 Hz

interface RoomPlayer {
  id: string;
  nickname: string;
  character: CharacterId;
  score: number;
  isHost: boolean;
  connected: boolean;
}

interface PlayerPosSnapshot {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  animState: PlayerAnimState;
  finished: boolean;
  ts: number;
}

interface ActiveRoom {
  code: string;
  scenario: ScenarioId;
  scenarioChoice: ScenarioChoice;
  seed: number;
  round: number;
  totalRounds: number;
  phase: 'lobby' | 'countdown' | 'racing' | 'placing' | 'podium';
  obstacles: Obstacle[];
  players: Map<string, RoomPlayer>;
  sockets: Map<string, WebSocket>;
  positions: Map<string, PlayerPosSnapshot>;
  finishedTimes: Map<string, number>;
  roundPoints: Map<string, { finishPoints: number; speedPoints: number }>;
  placedPlayerIds: Set<string>;
  roundStartedAt: number | null;
  placementDeadline: number | null;
  lastRemovedObstacleName: string | null;
  winnerId: string | null;
  expiresAt: number;
  broadcastInterval: NodeJS.Timeout | null;
  phaseTimer: NodeJS.Timeout | null;
  cleanupTimer: NodeJS.Timeout | null;
}

interface SocketMeta {
  playerId: string;
  roomCode: string | null;
  posWindowStart: number;
  posCount: number;
  ctrlWindowStart: number;
  ctrlCount: number;
}

const rooms = new Map<string, ActiveRoom>();
const socketMeta = new WeakMap<WebSocket, SocketMeta>();

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeRoomCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(5);
    for (let i = 0; i < 5; i++) {
      code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function serializeRoom(room: ActiveRoom) {
  return {
    code: room.code,
    scenario: room.scenario,
    scenarioChoice: room.scenarioChoice,
    seed: room.seed,
    round: room.round,
    totalRounds: room.totalRounds,
    phase: room.phase,
    obstacles: room.obstacles,
    players: Array.from(room.players.values()),
    placedPlayerIds: Array.from(room.placedPlayerIds),
    finishedPlayerIds: Array.from(room.finishedTimes.keys()),
    roundStartedAt: room.roundStartedAt,
    placementDeadline: room.placementDeadline,
    lastRemovedObstacleName: room.lastRemovedObstacleName,
    winnerId: room.winnerId,
    expiresAt: room.expiresAt,
  };
}

function persistRoom(room: ActiveRoom): void {
  void roomStore.saveRoom({
    code: room.code,
    scenario: room.scenario,
    scenarioChoice: room.scenarioChoice,
    seed: room.seed,
    round: room.round,
    totalRounds: room.totalRounds,
    phase: room.phase,
    obstacles: room.obstacles,
    players: Array.from(room.players.values()),
    expiresAt: room.expiresAt,
  });
}

function broadcastRoomState(room: ActiveRoom): void {
  const serialized = serializeRoom(room);
  for (const [playerId, ws] of room.sockets.entries()) {
    sendJson(ws, { type: 'room_state', room: serialized, yourId: playerId });
  }
}

function broadcastToRoom(room: ActiveRoom, payload: unknown): void {
  const text = JSON.stringify(payload);
  for (const ws of room.sockets.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(text);
    }
  }
}

function clearTimers(room: ActiveRoom): void {
  if (room.phaseTimer) {
    clearTimeout(room.phaseTimer);
    room.phaseTimer = null;
  }
  if (room.broadcastInterval) {
    clearInterval(room.broadcastInterval);
    room.broadcastInterval = null;
  }
  if (room.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = null;
  }
}

function startPosBroadcastLoop(room: ActiveRoom): void {
  if (room.broadcastInterval) clearInterval(room.broadcastInterval);
  room.broadcastInterval = setInterval(() => {
    if (room.phase !== 'racing' && room.phase !== 'countdown') return;
    if (room.positions.size === 0 || room.sockets.size === 0) return;
    const snapshots = Array.from(room.positions.values());
    broadcastToRoom(room, { type: 'pos_broadcast', snapshots });
  }, POS_BROADCAST_MS);
}

function startRound(room: ActiveRoom, roundNumber: number): void {
  if (room.phaseTimer) {
    clearTimeout(room.phaseTimer);
    room.phaseTimer = null;
  }
  room.round = roundNumber;
  room.scenario = resolveScenario(room.scenarioChoice, roundNumber);
  room.finishedTimes.clear();
  room.roundPoints.clear();
  room.placedPlayerIds.clear();
  room.placementDeadline = null;
  room.lastRemovedObstacleName = null;
  room.positions.clear();
  room.phase = 'countdown';

  const startAt = Date.now() + COUNTDOWN_MS;
  room.roundStartedAt = startAt;

  persistRoom(room);
  broadcastToRoom(room, {
    type: 'round_start',
    round: room.round,
    scenario: room.scenario,
    seed: room.seed,
    obstacles: room.obstacles,
    startAt,
  });
  broadcastRoomState(room);
  startPosBroadcastLoop(room);

  room.phaseTimer = setTimeout(() => {
    if (room.phase !== 'countdown') return;
    room.phase = 'racing';
    room.roundStartedAt = Date.now();
    broadcastRoomState(room);

    room.phaseTimer = setTimeout(() => {
      if (room.phase === 'racing') {
        endRound(room);
      }
    }, ROUND_LIMIT_MS);
  }, COUNTDOWN_MS);
}

function endRound(room: ActiveRoom): void {
  if (room.phase !== 'racing') return;
  if (room.phaseTimer) {
    clearTimeout(room.phaseTimer);
    room.phaseTimer = null;
  }
  if (room.broadcastInterval) {
    clearInterval(room.broadcastInterval);
    room.broadcastInterval = null;
  }

  let removedObstacleId: string | null = null;
  let removedObstacleName: string | null = null;

  // Regla: si nadie llegó, se quita el último obstáculo colocado por jugadores
  if (room.finishedTimes.size === 0) {
    const playerPlaced = room.obstacles.filter((o) => o.roundPlaced > 0);
    if (playerPlaced.length > 0) {
      const last = playerPlaced[playerPlaced.length - 1];
      removedObstacleId = last.id;
      removedObstacleName = OBSTACLE_NAMES[last.type];
      room.obstacles = room.obstacles.filter((o) => o.id !== last.id);
      room.lastRemovedObstacleName = removedObstacleName;
    }
  }

  const summaries: Record<string, { finishPoints: number; speedPoints: number }> = {};
  for (const player of room.players.values()) {
    summaries[player.id] = room.roundPoints.get(player.id) ?? {
      finishPoints: 0,
      speedPoints: 0,
    };
  }

  broadcastToRoom(room, {
    type: 'round_end',
    removedObstacleId,
    removedObstacleName,
    summaries,
  });

  if (room.round >= room.totalRounds) {
    room.phase = 'podium';
    let topScore = -1;
    let winnerId: string | null = null;
    for (const p of room.players.values()) {
      if (p.score > topScore) {
        topScore = p.score;
        winnerId = p.id;
      }
    }
    room.winnerId = winnerId;
    persistRoom(room);
    broadcastRoomState(room);
    return;
  }

  // Breve pausa para mostrar resultados antes de pasar a colocar obstáculos
  room.phaseTimer = setTimeout(() => {
    if (room.players.size === 0) return;
    room.phase = 'placing';
    room.placedPlayerIds.clear();
    room.placementDeadline = Date.now() + PLACEMENT_LIMIT_MS;
    persistRoom(room);
    broadcastRoomState(room);

    room.phaseTimer = setTimeout(() => {
      if (room.phase === 'placing') {
        startRound(room, room.round + 1);
      }
    }, PLACEMENT_LIMIT_MS);
  }, ROUND_END_PAUSE_MS);
}

function removePlayerFromRoom(ws: WebSocket, meta: SocketMeta): void {
  if (!meta.roomCode) return;
  const room = rooms.get(meta.roomCode);
  meta.roomCode = null;
  if (!room) return;

  const wasHost = room.players.get(meta.playerId)?.isHost ?? false;
  room.players.delete(meta.playerId);
  room.sockets.delete(meta.playerId);
  room.positions.delete(meta.playerId);
  room.placedPlayerIds.delete(meta.playerId);

  if (room.players.size === 0) {
    clearTimers(room);
    room.cleanupTimer = setTimeout(() => {
      if (room.players.size === 0) {
        rooms.delete(room.code);
        void roomStore.deleteRoom(room.code);
      }
    }, 30000);
    return;
  }

  // Promover nuevo anfitrión si salió el actual
  if (wasHost) {
    const nextHost = room.players.values().next().value;
    if (nextHost) nextHost.isHost = true;
  }

  // Si estábamos colocando y todos los restantes ya colocaron, avanzar
  if (room.phase === 'placing' && room.placedPlayerIds.size >= room.players.size) {
    startRound(room, room.round + 1);
    return;
  }

  // Si estábamos corriendo y todos los restantes ya llegaron, cerrar ronda
  if (room.phase === 'racing' && room.finishedTimes.size >= room.players.size) {
    endRound(room);
    return;
  }

  persistRoom(room);
  broadcastRoomState(room);
}

function isOriginAllowed(origin: string | undefined): boolean {
  if (!ALLOWED_ORIGIN) return true;
  if (!origin) return true;
  const allowed = ALLOWED_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);
  if (allowed.includes('*')) return true;
  return (
    allowed.includes(origin) ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:')
  );
}

function checkRateLimit(
  ws: WebSocket,
  meta: SocketMeta,
  isPos: boolean
): 'allow' | 'drop' | 'close' {
  const now = Date.now();
  if (isPos) {
    if (now - meta.posWindowStart >= 1000) {
      meta.posWindowStart = now;
      meta.posCount = 0;
    }
    meta.posCount += 1;
    if (meta.posCount > 35) {
      ws.close(1008, 'Frecuencia excesiva');
      return 'close';
    }
    return meta.posCount > 15 ? 'drop' : 'allow';
  }

  if (now - meta.ctrlWindowStart >= 1000) {
    meta.ctrlWindowStart = now;
    meta.ctrlCount = 0;
  }
  meta.ctrlCount += 1;
  if (meta.ctrlCount > 14) {
    ws.close(1008, 'Frecuencia excesiva');
    return 'close';
  }
  return meta.ctrlCount > 6 ? 'drop' : 'allow';
}

const server = http.createServer((req, res) => {
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        rooms: rooms.size,
        redis: roomStore.isUsingRedis(),
      })
    );
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocketServer({
  server,
  maxPayload: 2048,
  verifyClient: ({ origin }, cb) => {
    cb(isOriginAllowed(origin), 403, 'Origen no permitido');
  },
});

wss.on('connection', (ws: WebSocket) => {
  const meta: SocketMeta = {
    playerId: crypto.randomUUID().slice(0, 12),
    roomCode: null,
    posWindowStart: Date.now(),
    posCount: 0,
    ctrlWindowStart: Date.now(),
    ctrlCount: 0,
  };
  socketMeta.set(ws, meta);

  ws.on('message', (raw, isBinary) => {
    if (isBinary) {
      ws.close(1003, 'Solo mensajes JSON');
      return;
    }

    const rawBuf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw));
    if (rawBuf.byteLength > MAX_MSG_BYTES) {
      ws.close(1009, 'Mensaje demasiado grande');
      return;
    }

    let msg: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawBuf.toString('utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      msg = parsed as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';
    const rl = checkRateLimit(ws, meta, type === 'pos');
    if (rl !== 'allow') return;

    if (type === 'ping') {
      sendJson(ws, { type: 'pong', t: typeof msg.t === 'number' ? msg.t : Date.now() });
      return;
    }

    if (type === 'create_room') {
      if (meta.roomCode) removePlayerFromRoom(ws, meta);
      if (rooms.size >= MAX_ROOMS) {
        sendJson(ws, {
          type: 'error',
          message: 'Se alcanzó el límite de salas activas. Intenta más tarde.',
        });
        return;
      }

      const code = makeRoomCode();
      const scenarioChoice = sanitizeScenarioChoice(msg.scenarioChoice);
      const seed = Math.floor(Math.random() * 999999) + 1;
      const room: ActiveRoom = {
        code,
        scenario: resolveScenario(scenarioChoice, 1),
        scenarioChoice,
        seed,
        round: 1,
        totalRounds: TOTAL_ROUNDS,
        phase: 'lobby',
        obstacles: generateBaseObstacles(seed),
        players: new Map(),
        sockets: new Map(),
        positions: new Map(),
        finishedTimes: new Map(),
        roundPoints: new Map(),
        placedPlayerIds: new Set(),
        roundStartedAt: null,
        placementDeadline: null,
        lastRemovedObstacleName: null,
        winnerId: null,
        expiresAt: Date.now() + ROOM_TTL_SECONDS * 1000,
        broadcastInterval: null,
        phaseTimer: null,
        cleanupTimer: null,
      };

      const player: RoomPlayer = {
        id: meta.playerId,
        nickname: sanitizeNickname(msg.nickname),
        character: sanitizeCharacter(msg.character),
        score: 0,
        isHost: true,
        connected: true,
      };

      room.players.set(player.id, player);
      room.sockets.set(player.id, ws);
      rooms.set(code, room);
      meta.roomCode = code;

      persistRoom(room);
      broadcastRoomState(room);
      return;
    }

    if (type === 'join_room' || type === 'join') {
      const code = sanitizeRoomCode(msg.code);
      if (!code) {
        sendJson(ws, {
          type: 'error',
          message: 'Escribe un código de sala válido de 5 caracteres.',
        });
        return;
      }
      const room = rooms.get(code);
      if (!room) {
        sendJson(ws, { type: 'error', message: 'Sala no encontrada o expirada.' });
        return;
      }
      if (room.players.size >= MAX_PLAYERS) {
        sendJson(ws, {
          type: 'error',
          message: `La sala está llena (máximo ${MAX_PLAYERS} jugadores).`,
        });
        return;
      }
      if (room.phase !== 'lobby') {
        sendJson(ws, {
          type: 'error',
          message: 'La carrera ya comenzó en esta sala.',
        });
        return;
      }

      if (meta.roomCode && meta.roomCode !== code) {
        removePlayerFromRoom(ws, meta);
      }
      if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
      }

      const player: RoomPlayer = {
        id: meta.playerId,
        nickname: sanitizeNickname(msg.nickname),
        character: sanitizeCharacter(msg.character),
        score: 0,
        isHost: room.players.size === 0,
        connected: true,
      };

      room.players.set(player.id, player);
      room.sockets.set(player.id, ws);
      meta.roomCode = code;

      persistRoom(room);
      broadcastRoomState(room);
      return;
    }

    if (!meta.roomCode) return;
    const room = rooms.get(meta.roomCode);
    if (!room) return;
    const me = room.players.get(meta.playerId);
    if (!me) return;

    if (type === 'update_character') {
      if (room.phase !== 'lobby') return;
      me.character = sanitizeCharacter(msg.character);
      persistRoom(room);
      broadcastRoomState(room);
      return;
    }

    if (type === 'update_scenario') {
      if (!me.isHost || room.phase !== 'lobby') return;
      room.scenarioChoice = sanitizeScenarioChoice(msg.scenarioChoice);
      room.scenario = resolveScenario(room.scenarioChoice, 1);
      persistRoom(room);
      broadcastRoomState(room);
      return;
    }

    if (type === 'start_game') {
      if (!me.isHost) {
        sendJson(ws, { type: 'error', message: 'Solo el anfitrión puede iniciar.' });
        return;
      }
      if (room.players.size < MIN_PLAYERS) {
        sendJson(ws, {
          type: 'error',
          message: `Se necesitan al menos ${MIN_PLAYERS} jugadores para empezar.`,
        });
        return;
      }
      if (room.phase !== 'lobby') return;

      if (msg.scenarioChoice) {
        room.scenarioChoice = sanitizeScenarioChoice(msg.scenarioChoice);
      }
      room.seed = Math.floor(Math.random() * 999999) + 1;
      room.obstacles = generateBaseObstacles(room.seed);
      room.winnerId = null;
      for (const p of room.players.values()) p.score = 0;

      startRound(room, 1);
      return;
    }

    if (type === 'play_again') {
      if (!me.isHost) return;
      clearTimers(room);
      room.phase = 'lobby';
      room.round = 1;
      room.winnerId = null;
      room.placedPlayerIds.clear();
      room.finishedTimes.clear();
      room.lastRemovedObstacleName = null;
      for (const p of room.players.values()) p.score = 0;
      persistRoom(room);
      broadcastRoomState(room);
      return;
    }

    if (type === 'pos') {
      if (room.phase !== 'racing') return;
      if (
        !isFiniteInRange(msg.x, 0, 3600) ||
        !isFiniteInRange(msg.y, -400, 700) ||
        !isFiniteInRange(msg.vx, -1500, 1500) ||
        !isFiniteInRange(msg.vy, -1500, 1500)
      ) {
        return;
      }
      const facing: 1 | -1 = msg.facing === -1 ? -1 : 1;
      const animState: PlayerAnimState =
        typeof msg.animState === 'string' && ANIM_SET.has(msg.animState as PlayerAnimState)
          ? (msg.animState as PlayerAnimState)
          : 'run';

      room.positions.set(meta.playerId, {
        id: meta.playerId,
        x: msg.x,
        y: msg.y,
        vx: msg.vx,
        vy: msg.vy,
        facing,
        animState,
        finished: room.finishedTimes.has(meta.playerId),
        ts: Date.now(),
      });
      return;
    }

    if (type === 'finish') {
      if (room.phase !== 'racing') return;
      if (room.finishedTimes.has(meta.playerId)) return;

      const serverElapsed = room.roundStartedAt
        ? Math.max(0.5, (Date.now() - room.roundStartedAt) / 1000)
        : ROUND_TIME_LIMIT;
      const clientTime = isFiniteInRange(msg.finishTime, 0.5, ROUND_TIME_LIMIT)
        ? msg.finishTime
        : serverElapsed;
      // Usa el mayor razonable para evitar reportes artificialmente cortos
      const finishTime = Math.min(ROUND_TIME_LIMIT, Math.max(clientTime, serverElapsed - 1.2));

      const finishPoints = 100;
      const speedPoints = Math.max(
        0,
        Math.round(100 * (1 - Math.max(0, Math.min(ROUND_TIME_LIMIT, finishTime)) / ROUND_TIME_LIMIT))
      );

      room.finishedTimes.set(meta.playerId, finishTime);
      room.roundPoints.set(meta.playerId, { finishPoints, speedPoints });
      me.score += finishPoints + speedPoints;

      const pos = room.positions.get(meta.playerId);
      if (pos) pos.finished = true;

      broadcastToRoom(room, {
        type: 'player_finished',
        playerId: meta.playerId,
        finishTime: Number(finishTime.toFixed(2)),
        finishPoints,
        speedPoints,
      });
      broadcastRoomState(room);

      if (room.finishedTimes.size >= room.players.size) {
        endRound(room);
      }
      return;
    }

    if (type === 'place_obstacle') {
      if (room.phase !== 'placing') return;
      if (room.placedPlayerIds.has(meta.playerId)) return;

      const obsType = typeof msg.obstacleType === 'string' ? (msg.obstacleType as ObstacleType) : null;
      const x = typeof msg.x === 'number' ? Math.round(msg.x) : NaN;
      if (!obsType || !OBSTACLE_SET.has(obsType)) {
        sendJson(ws, { type: 'error', message: 'Tipo de obstáculo inválido.' });
        return;
      }

      const check = validateObstaclePlacement({ type: obsType, x }, room.obstacles);
      if (!check.valid) {
        sendJson(ws, {
          type: 'error',
          message: check.reason ?? 'No se puede colocar el obstáculo ahí.',
        });
        return;
      }

      const newObs: Obstacle = {
        id: `mp-${room.round}-${meta.playerId}`,
        type: obsType,
        x,
        placedBy: me.nickname,
        roundPlaced: room.round,
        seedOffset: Number(((room.round * 1.37 + room.obstacles.length * 0.71) % (Math.PI * 2)).toFixed(3)),
      };

      room.obstacles.push(newObs);
      room.placedPlayerIds.add(meta.playerId);
      persistRoom(room);
      broadcastRoomState(room);

      if (room.placedPlayerIds.size >= room.players.size) {
        startRound(room, room.round + 1);
      }
      return;
    }

    if (type === 'kick') {
      if (!me.isHost) {
        sendJson(ws, { type: 'error', message: 'Solo el anfitrión puede expulsar.' });
        return;
      }
      const targetId = typeof msg.targetPlayerId === 'string' ? msg.targetPlayerId : '';
      if (!targetId || targetId === meta.playerId) return;

      const targetSocket = room.sockets.get(targetId);
      if (targetSocket) {
        sendJson(targetSocket, {
          type: 'kicked',
          reason: 'El anfitrión te expulsó de la sala.',
        });
        const tMeta = socketMeta.get(targetSocket);
        if (tMeta) removePlayerFromRoom(targetSocket, tMeta);
        targetSocket.close(4001, 'Expulsado');
      }
      return;
    }

    if (type === 'leave_room') {
      removePlayerFromRoom(ws, meta);
    }
  });

  ws.on('close', () => {
    removePlayerFromRoom(ws, meta);
  });

  ws.on('error', () => {
    removePlayerFromRoom(ws, meta);
  });
});

// Sin datos personales ni logs de jugadores
server.listen(PORT, () => {
  console.log(`ws-server listening on port ${PORT} (redis=${roomStore.isUsingRedis()})`);
});
