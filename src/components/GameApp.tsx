'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '@/game/audio';
import {
  CHARACTERS,
  CHARACTER_ORDER,
  COUNTDOWN_SECONDS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  OBSTACLE_DEFS,
  OBSTACLE_ORDER,
  ROUND_TIME_LIMIT,
  SCENARIOS,
  SCENARIO_ORDER,
  TOTAL_ROUNDS,
} from '@/game/constants';
import { RoomClient } from '@/game/net';
import { calculateRoundScore } from '@/game/physics';
import { generateBaseObstacles, validateObstaclePlacement } from '@/game/track';
import type {
  CharacterId,
  GamePhase,
  Obstacle,
  ObstacleType,
  PlacementValidation,
  RemotePlayerSnapshot,
  RoomState,
  RoundSummary,
  ScenarioChoice,
  ScenarioId,
  ServerToClientMsg,
} from '@/game/types';
import { CharacterPreview } from './CharacterPreview';
import { GameCanvas, type LocalPositionPayload } from './GameCanvas';

const OBSTACLE_ICON: Record<ObstacleType, string> = {
  log: '🪵',
  mud: '💧',
  yarn: '🧶',
  branch: '🌿',
  pit: '🕳️',
  mushroom: '🍄',
};

const SCENARIO_ICON: Record<ScenarioId, string> = {
  forest: '🌲',
  snow: '🏔️',
  city: '🌃',
};

function resolveScenario(choice: ScenarioChoice, round: number): ScenarioId {
  if (choice !== 'rotate') return choice;
  return SCENARIO_ORDER[(round - 1) % SCENARIO_ORDER.length];
}

function formatTime(seconds: number): string {
  return `${seconds.toFixed(1)} s`;
}

export function GameApp() {
  const [nickname, setNickname] = useState('Corredor');
  const [character, setCharacter] = useState<CharacterId>('fox');
  const [scenarioChoice, setScenarioChoice] = useState<ScenarioChoice>('rotate');

  // Modo: solitario o sala multijugador
  const [mode, setMode] = useState<'solo' | 'multi'>('solo');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [netError, setNetError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Estado multijugador
  const clientRef = useRef<RoomClient | null>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [myId, setMyId] = useState<string | null>(null);
  const myIdRef = useRef<string | null>(null);
  const [remoteSnapshots, setRemoteSnapshots] = useState<RemotePlayerSnapshot[]>([]);
  const [mpRoundRemoved, setMpRoundRemoved] = useState<string | null>(null);
  const [mpRoundSummaries, setMpRoundSummaries] = useState<Record<string, { finishPoints: number; speedPoints: number }> | null>(null);
  const [mpLocalFinished, setMpLocalFinished] = useState(false);
  const [mpPlacedDone, setMpPlacedDone] = useState(false);
  const [placeTimeLeft, setPlaceTimeLeft] = useState(25);

  const [phase, setPhase] = useState<GamePhase>('menu');
  const [round, setRound] = useState(1);
  const [roundKey, setRoundKey] = useState(0);
  const [seed, setSeed] = useState(2026);
  const [obstacles, setObstacles] = useState<Obstacle[]>([]);
  const [lastPlacedId, setLastPlacedId] = useState<string | null>(null);
  const [totalScore, setTotalScore] = useState(0);
  const [summaries, setSummaries] = useState<RoundSummary[]>([]);
  const [currentSummary, setCurrentSummary] = useState<RoundSummary | null>(null);

  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS);
  const [hudTime, setHudTime] = useState(0);
  const [hudProgress, setHudProgress] = useState(0);
  const [hudDizzy, setHudDizzy] = useState(false);
  const [hudMud, setHudMud] = useState(false);

  const [muted, setMuted] = useState(false);
  const [showTouchControls, setShowTouchControls] = useState(false);

  // Estado de colocación de obstáculo entre rondas
  const [selectedObstacleType, setSelectedObstacleType] =
    useState<ObstacleType>('log');
  const [pendingPlaceX, setPendingPlaceX] = useState(760);
  const [pendingValidation, setPendingValidation] =
    useState<PlacementValidation>({ valid: true });

  const countdownTimerRef = useRef<number | null>(null);
  const activeScenario = useMemo(
    () =>
      mode === 'multi' && room
        ? room.scenario
        : resolveScenario(scenarioChoice, round),
    [mode, room, scenarioChoice, round]
  );

  const meInRoom = useMemo(
    () => room?.players.find((p) => p.id === myId) ?? null,
    [room, myId]
  );
  const isHost = Boolean(meInRoom?.isHost);

  const remoteMeta = useMemo(() => {
    const map: Record<string, { nickname: string; character: CharacterId }> = {};
    if (room) {
      for (const p of room.players) {
        map[p.id] = { nickname: p.nickname, character: p.character };
      }
    }
    return map;
  }, [room]);

  const clearCountdownTimer = useCallback(() => {
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const disconnectMulti = useCallback(() => {
    clearCountdownTimer();
    if (clientRef.current) {
      clientRef.current.send({ type: 'leave_room' });
      clientRef.current.close();
      clientRef.current = null;
    }
    setRoom(null);
    setMyId(null);
    setRemoteSnapshots([]);
    setMode('solo');
    setConnecting(false);
    setMpLocalFinished(false);
    setMpPlacedDone(false);
    setMpRoundRemoved(null);
    setMpRoundSummaries(null);
  }, [clearCountdownTimer]);

  // Mostrar controles táctiles automáticamente al detectar uso táctil
  useEffect(() => {
    const onFirstTouch = () => {
      setShowTouchControls(true);
    };
    window.addEventListener('touchstart', onFirstTouch, { once: true, passive: true });
    return () => {
      window.removeEventListener('touchstart', onFirstTouch);
    };
  }, []);

  // Actualizar reloj del tiempo límite de colocación en multijugador
  useEffect(() => {
    if (mode !== 'multi' || phase !== 'placing' || !room?.placementDeadline) return;
    const deadline = room.placementDeadline;
    const update = () => {
      setPlaceTimeLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    };
    update();
    const id = window.setInterval(update, 400);
    return () => window.clearInterval(id);
  }, [mode, phase, room?.placementDeadline]);

  // Limpiar intervalos y WebSocket al desmontar
  useEffect(() => {
    return () => {
      clearCountdownTimer();
      clientRef.current?.close();
    };
  }, [clearCountdownTimer]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const startLocalCountdown = useCallback(() => {
    clearCountdownTimer();
    setCountdown(COUNTDOWN_SECONDS);
    setHudTime(0);
    setHudProgress(0);
    setHudDizzy(false);
    setHudMud(false);
    setPhase('countdown');
    soundEngine.unlock();
    soundEngine.tick();

    let count = COUNTDOWN_SECONDS;
    countdownTimerRef.current = window.setInterval(() => {
      count -= 1;
      if (count > 0) {
        setCountdown(count);
        soundEngine.tick();
      } else {
        clearCountdownTimer();
        setCountdown(0);
        setPhase('racing');
        soundEngine.go();
      }
    }, 850);
  }, [clearCountdownTimer]);

  const startMultiplayerCountdown = useCallback(
    (startAt: number) => {
      clearCountdownTimer();
      setHudTime(0);
      setHudProgress(0);
      setHudDizzy(false);
      setHudMud(false);
      setMpLocalFinished(false);
      setMpPlacedDone(false);
      setMpRoundRemoved(null);
      setMpRoundSummaries(null);
      setRemoteSnapshots([]);
      setPhase('countdown');
      soundEngine.unlock();

      let lastCount = -1;
      const tick = () => {
        const rem = Math.ceil((startAt - Date.now()) / 1000);
        if (rem > 0) {
          if (rem !== lastCount) {
            lastCount = rem;
            setCountdown(rem);
            soundEngine.tick();
          }
        } else {
          clearCountdownTimer();
          setCountdown(0);
          setPhase('racing');
          soundEngine.go();
        }
      };
      tick();
      countdownTimerRef.current = window.setInterval(tick, 150);
    },
    [clearCountdownTimer]
  );

  // Manejar mensajes entrantes del servidor WebSocket (Render)
  const handleServerMessage = useCallback(
    (msg: ServerToClientMsg) => {
      if (msg.type === 'room_state') {
        const nextRoom = msg.room;
        setRoom(nextRoom);
        setMyId(msg.yourId);
        myIdRef.current = msg.yourId;
        setSeed(nextRoom.seed);
        setRound(nextRoom.round);
        setObstacles(nextRoom.obstacles);
        setConnecting(false);
        setNetError(null);

        const me = nextRoom.players.find((p) => p.id === msg.yourId);
        if (me) setTotalScore(me.score);

        const playerPlaced = nextRoom.obstacles.filter((o) => o.roundPlaced > 0);
        setLastPlacedId(
          playerPlaced.length > 0
            ? playerPlaced[playerPlaced.length - 1].id
            : null
        );
        setMpPlacedDone(nextRoom.placedPlayerIds.includes(msg.yourId));

        if (nextRoom.phase === 'lobby') {
          clearCountdownTimer();
          setPhase('lobby');
        } else if (nextRoom.phase === 'placing') {
          clearCountdownTimer();
          setPhase('placing');
        } else if (nextRoom.phase === 'podium') {
          clearCountdownTimer();
          setPhase((prev) => {
            if (prev !== 'podium') soundEngine.victory();
            return 'podium';
          });
        } else if (nextRoom.phase === 'racing') {
          setPhase((prev) => (prev === 'countdown' || prev === 'racing' ? 'racing' : prev));
        }
      } else if (msg.type === 'round_start') {
        setRound(msg.round);
        setSeed(msg.seed);
        setObstacles(msg.obstacles);
        setRoundKey((k) => k + 1);
        startMultiplayerCountdown(msg.startAt);
      } else if (msg.type === 'pos_broadcast') {
        setRemoteSnapshots(msg.snapshots);
      } else if (msg.type === 'player_finished') {
        if (msg.playerId === myIdRef.current) {
          setMpLocalFinished(true);
        }
      } else if (msg.type === 'round_end') {
        clearCountdownTimer();
        setMpRoundRemoved(msg.removedObstacleName);
        setMpRoundSummaries(msg.summaries);
        setPhase((prev) => (prev === 'podium' ? 'podium' : 'round_end'));
      } else if (msg.type === 'kicked') {
        disconnectMulti();
        setNetError(msg.reason || 'El anfitrión te expulsó de la sala.');
        setPhase('menu');
      } else if (msg.type === 'error') {
        setConnecting(false);
        setNetError(msg.message);
        soundEngine.invalid();
      }
    },
    [clearCountdownTimer, disconnectMulti, startMultiplayerCountdown]
  );

  const openRoomConnection = useCallback(
    (onConnected: (client: RoomClient) => void) => {
      setNetError(null);
      setConnecting(true);
      soundEngine.unlock();

      if (clientRef.current) {
        clientRef.current.close();
        clientRef.current = null;
      }

      const client = new RoomClient({
        onOpen: () => {
          setMode('multi');
          onConnected(client);
        },
        onMessage: handleServerMessage,
        onError: () => {
          setConnecting(false);
          setNetError(
            'No se pudo conectar con el servidor WebSocket. Verifica que ws-server esté corriendo.'
          );
        },
        onClose: () => {
          setConnecting(false);
        },
      });
      clientRef.current = client;
      client.connect();
    },
    [handleServerMessage]
  );

  // Actualizar referencia de onMessage cuando cambie handleServerMessage (por myId)
  useEffect(() => {
    if (!clientRef.current) return;
    // El handler usa callbacks de React y room_state siempre incluye yourId
  }, [handleServerMessage]);

  const handleCreateRoom = useCallback(() => {
    const safeName = nickname.trim() || 'Corredor';
    openRoomConnection((client) => {
      client.send({
        type: 'create_room',
        nickname: safeName,
        character,
        scenarioChoice,
      });
    });
  }, [nickname, character, scenarioChoice, openRoomConnection]);

  const handleJoinRoom = useCallback(() => {
    const clean = roomCodeInput.trim().toUpperCase();
    if (clean.length !== 5) {
      setNetError('Escribe el código de 5 caracteres de la sala.');
      soundEngine.invalid();
      return;
    }
    const safeName = nickname.trim() || 'Corredor';
    openRoomConnection((client) => {
      client.send({
        type: 'join_room',
        code: clean,
        nickname: safeName,
        character,
      });
    });
  }, [roomCodeInput, nickname, character, openRoomConnection]);

  const handleSendPosition = useCallback((snap: LocalPositionPayload) => {
    if (clientRef.current && clientRef.current.isOpen()) {
      clientRef.current.send({ type: 'pos', ...snap });
    }
  }, []);

  // ============================================================
  // Flujo del modo solitario (intacto)
  // ============================================================

  const startNewSoloGame = useCallback(() => {
    disconnectMulti();
    setMode('solo');
    setNetError(null);
    const newSeed = Math.floor(Math.random() * 999999) + 1;
    const base = generateBaseObstacles(newSeed);
    setSeed(newSeed);
    setObstacles(base);
    setLastPlacedId(null);
    setRound(1);
    setTotalScore(0);
    setSummaries([]);
    setCurrentSummary(null);
    setRoundKey((k) => k + 1);
    startLocalCountdown();
  }, [disconnectMulti, startLocalCountdown]);

  const finishSoloRound = useCallback(
    (finished: boolean, finishTime: number | null) => {
      const score = calculateRoundScore(finished, finishTime);
      let removedName: string | null = null;
      let nextObstacles = obstacles;
      let nextLastPlacedId = lastPlacedId;

      if (!finished) {
        const playerPlaced = obstacles.filter((o) => o.roundPlaced > 0);
        if (playerPlaced.length > 0) {
          const last = playerPlaced[playerPlaced.length - 1];
          removedName = OBSTACLE_DEFS[last.type].name;
          nextObstacles = obstacles.filter((o) => o.id !== last.id);
          const remainingPlayerPlaced = nextObstacles.filter(
            (o) => o.roundPlaced > 0
          );
          nextLastPlacedId =
            remainingPlayerPlaced.length > 0
              ? remainingPlayerPlaced[remainingPlayerPlaced.length - 1].id
              : null;
          setObstacles(nextObstacles);
          setLastPlacedId(nextLastPlacedId);
        }
      }

      const summary: RoundSummary = {
        round,
        scenario: activeScenario,
        finished,
        finishTime,
        finishPoints: score.finishPoints,
        speedPoints: score.speedPoints,
        totalRoundPoints: score.totalRoundPoints,
        removedObstacleName: removedName,
        placedObstacleName: null,
        nobodyFinished: !finished,
      };

      setTotalScore((prev) => prev + score.totalRoundPoints);
      setSummaries((prev) => [...prev, summary]);
      setCurrentSummary(summary);

      if (round >= TOTAL_ROUNDS) {
        setPhase('podium');
        soundEngine.victory();
      } else {
        setPhase('round_end');
      }
    },
    [obstacles, lastPlacedId, round, activeScenario]
  );

  const handleRoundFinish = useCallback(
    (finishTime: number) => {
      if (mode === 'multi') {
        setMpLocalFinished(true);
        clientRef.current?.send({ type: 'finish', finishTime });
        return;
      }
      finishSoloRound(true, finishTime);
    },
    [mode, finishSoloRound]
  );

  const handleRoundTimeout = useCallback(() => {
    if (mode === 'multi') return; // El servidor decide el fin de ronda
    soundEngine.invalid();
    finishSoloRound(false, null);
  }, [mode, finishSoloRound]);

  const handleHudUpdate = useCallback(
    (timeElapsed: number, progress: number, dizzy: boolean, mud: boolean) => {
      setHudTime(timeElapsed);
      setHudProgress(progress);
      setHudDizzy(dizzy);
      setHudMud(mud);
    },
    []
  );

  const handlePlaceSelect = useCallback(
    (x: number, validation: PlacementValidation) => {
      setPendingPlaceX(x);
      setPendingValidation(validation);
    },
    []
  );

  const confirmObstacleAndNextRound = useCallback(() => {
    const check = validateObstaclePlacement(
      { type: selectedObstacleType, x: pendingPlaceX },
      obstacles
    );
    if (!check.valid) {
      soundEngine.invalid();
      setPendingValidation(check);
      return;
    }

    if (mode === 'multi') {
      soundEngine.place();
      setMpPlacedDone(true);
      clientRef.current?.send({
        type: 'place_obstacle',
        obstacleType: selectedObstacleType,
        x: pendingPlaceX,
      });
      return;
    }

    const newObs: Obstacle = {
      id: `p-${round}-${Date.now()}`,
      type: selectedObstacleType,
      x: pendingPlaceX,
      placedBy: nickname.trim() || 'Corredor',
      roundPlaced: round,
      seedOffset: (round * 1.37) % (Math.PI * 2),
    };

    soundEngine.place();
    setObstacles((prev) => [...prev, newObs]);
    setLastPlacedId(newObs.id);
    setRound((r) => r + 1);
    setRoundKey((k) => k + 1);
    startLocalCountdown();
  }, [
    mode,
    selectedObstacleType,
    pendingPlaceX,
    obstacles,
    round,
    nickname,
    startLocalCountdown,
  ]);

  const skipObstacleAndNextRound = useCallback(() => {
    if (mode === 'multi') return;
    setRound((r) => r + 1);
    setRoundKey((k) => k + 1);
    startLocalCountdown();
  }, [mode, startLocalCountdown]);

  const copyRoomCode = useCallback(() => {
    if (!room) return;
    void navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  }, [room]);

  const safeNickname = nickname.trim() || 'Corredor';
  const timeLeft = Math.max(0, ROUND_TIME_LIMIT - hudTime);

  const rankedPlayers = useMemo(() => {
    if (!room) return [];
    return [...room.players].sort((a, b) => b.score - a.score);
  }, [room]);

  const mpWinner = useMemo(() => {
    if (!room || rankedPlayers.length === 0) return null;
    return rankedPlayers.find((p) => p.id === room.winnerId) ?? rankedPlayers[0];
  }, [room, rankedPlayers]);

  return (
    <div className="page-shell">
      <header className="top-bar">
        <div className="brand-block">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
              <ellipse cx="12" cy="15.5" rx="5.2" ry="4" />
              <ellipse cx="6.2" cy="10.2" rx="2.1" ry="2.6" transform="rotate(-18 6.2 10.2)" />
              <ellipse cx="9.8" cy="7.2" rx="2.0" ry="2.5" transform="rotate(-6 9.8 7.2)" />
              <ellipse cx="14.2" cy="7.2" rx="2.0" ry="2.5" transform="rotate(6 14.2 7.2)" />
              <ellipse cx="17.8" cy="10.2" rx="2.1" ry="2.6" transform="rotate(18 17.8 10.2)" />
            </svg>
          </span>
          <div>
            <h1 className="brand-title">El Gran Desafío</h1>
            <p className="brand-subtitle">
              The Republic of Furrys · {mode === 'multi' && room ? `Sala ${room.code}` : 'Pista y salas'}
            </p>
          </div>
        </div>

        <div className="top-actions">
          {phase !== 'menu' && phase !== 'lobby' && (
            <button
              type="button"
              id="btn-toggle-touch"
              className={`chip-btn ${showTouchControls ? 'is-active' : ''}`}
              onClick={() => setShowTouchControls((v) => !v)}
            >
              {showTouchControls ? '📱 Táctil: Sí' : '📱 Táctil: No'}
            </button>
          )}
          <button
            type="button"
            id="btn-toggle-mute"
            className="chip-btn"
            onClick={toggleMute}
            aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'}
          >
            {muted ? '🔇 Silenciado' : '🔊 Sonido'}
          </button>
          {phase !== 'menu' && (
            <button
              type="button"
              id="btn-back-menu"
              className="chip-btn"
              onClick={() => {
                disconnectMulti();
                setPhase('menu');
              }}
            >
              {mode === 'multi' ? 'Salir de sala' : 'Menú'}
            </button>
          )}
        </div>
      </header>

      <main className="main-content">
        {netError && (
          <div id="net-error-banner" className="alert-banner" role="alert">
            <span>{netError}</span>
            <button type="button" onClick={() => setNetError(null)} aria-label="Cerrar aviso">
              ✕
            </button>
          </div>
        )}

        {phase === 'menu' && (
          <section className="menu-layout" aria-label="Configurar partida">
            <div className="hero-card">
              <div className="hero-copy">
                <p className="eyebrow">Carrera de obstáculos · 5 rondas</p>
                <h2 className="hero-heading">
                  Corre, salta y conquista la bandera de{' '}
                  <span>The Republic of Furrys</span>
                </h2>
                <p className="hero-text">
                  Elige tu personaje favorito (todos corren igual de rápido). Juega
                  en solitario o crea una sala con código para 2 a 8 jugadores.
                </p>

                <label className="field-group" htmlFor="input-nickname">
                  <span className="field-label">Tu apodo (sin cuenta)</span>
                  <input
                    id="input-nickname"
                    type="text"
                    maxLength={16}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Corredor"
                    className="text-input"
                  />
                </label>

                <div className="field-group">
                  <span className="field-label">Escenario</span>
                  <div className="scenario-pills" role="group" aria-label="Elegir escenario">
                    <button
                      type="button"
                      id="btn-scenario-rotate"
                      className={`scenario-pill ${scenarioChoice === 'rotate' ? 'is-selected' : ''}`}
                      onClick={() => setScenarioChoice('rotate')}
                    >
                      🔄 Rotar (los 3)
                    </button>
                    {SCENARIO_ORDER.map((id) => (
                      <button
                        key={id}
                        type="button"
                        id={`btn-scenario-${id}`}
                        className={`scenario-pill ${scenarioChoice === id ? 'is-selected' : ''}`}
                        onClick={() => setScenarioChoice(id)}
                      >
                        {SCENARIO_ICON[id]} {SCENARIOS[id].name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cta-row">
                  <button
                    type="button"
                    id="btn-start-solo"
                    className="btn-primary"
                    onClick={startNewSoloGame}
                  >
                    ¡Jugar en solitario!
                  </button>
                  <button
                    type="button"
                    id="btn-create-room"
                    className="btn-secondary"
                    disabled={connecting}
                    onClick={handleCreateRoom}
                  >
                    {connecting ? 'Conectando...' : 'Crear sala (2–8)'}
                  </button>
                </div>

                <div className="join-row">
                  <input
                    id="input-room-code"
                    type="text"
                    maxLength={5}
                    value={roomCodeInput}
                    onChange={(e) =>
                      setRoomCodeInput(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                      )
                    }
                    placeholder="CÓDIGO"
                    aria-label="Código de sala"
                    className="code-input"
                  />
                  <button
                    type="button"
                    id="btn-join-room"
                    className="btn-soft"
                    disabled={connecting}
                    onClick={handleJoinRoom}
                  >
                    Unirse a sala
                  </button>
                </div>
              </div>

              <div className="hero-mascot">
                <CharacterPreview
                  character={character}
                  animState="celebrate"
                  size={156}
                  scale={2.1}
                />
                <div className="mascot-badge">
                  <strong>{CHARACTERS[character].name}</strong>
                  <span>{CHARACTERS[character].tagline}</span>
                </div>
              </div>
            </div>

            <div className="picker-panel">
              <div className="picker-header">
                <h3>Elige tu personaje</h3>
                <span>6 diseños originales · misma velocidad y salto</span>
              </div>
              <div className="character-grid" role="radiogroup" aria-label="Personajes">
                {CHARACTER_ORDER.map((id) => {
                  const ch = CHARACTERS[id];
                  const selected = character === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      id={`btn-char-${id}`}
                      role="radio"
                      aria-checked={selected}
                      className={`character-card ${selected ? 'is-selected' : ''}`}
                      onClick={() => {
                        setCharacter(id);
                        soundEngine.unlock();
                        soundEngine.tick();
                      }}
                    >
                      <span
                        className="color-dot"
                        style={{ backgroundColor: ch.primary }}
                        aria-hidden="true"
                      />
                      <CharacterPreview
                        character={id}
                        animState={selected ? 'celebrate' : 'run'}
                        size={82}
                        scale={1.2}
                      />
                      <strong>{ch.name}</strong>
                      <small>{ch.tagline}</small>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="controls-strip">
              <span><strong>Teclado:</strong> ← / → o A / D correr · ↑ / W / Espacio saltar · M silenciar</span>
              <span><strong>Salas:</strong> se borran automáticamente en Render Key Value (Redis) a las 2 horas</span>
            </div>
          </section>
        )}

        {phase === 'lobby' && room && (
          <section className="lobby-card" aria-label="Sala multijugador">
            <div className="lobby-top">
              <div>
                <p className="eyebrow">Sala en espera · {room.players.length}/{MAX_PLAYERS} jugadores</p>
                <div className="room-code-row">
                  <strong id="room-code-badge" className="room-code-badge">
                    {room.code}
                  </strong>
                  <button
                    type="button"
                    id="btn-copy-code"
                    className="btn-soft"
                    onClick={copyRoomCode}
                  >
                    {copiedCode ? '✓ Copiado' : 'Copiar código'}
                  </button>
                </div>
                <p className="hero-text" style={{ marginBottom: 0 }}>
                  Comparte este código con tus amigos para que se unan. Sin cuentas ni datos personales.
                </p>
              </div>

              <div className="lobby-start-box">
                {isHost ? (
                  <>
                    <button
                      type="button"
                      id="btn-host-start"
                      className="btn-primary"
                      disabled={room.players.length < MIN_PLAYERS}
                      onClick={() =>
                        clientRef.current?.send({
                          type: 'start_game',
                          scenarioChoice: room.scenarioChoice,
                        })
                      }
                    >
                      ¡Iniciar carrera!
                    </button>
                    {room.players.length < MIN_PLAYERS && (
                      <small className="hint-text">
                        Esperando al menos {MIN_PLAYERS} jugadores...
                      </small>
                    )}
                  </>
                ) : (
                  <div className="waiting-pill">
                    Esperando a que el anfitrión inicie la carrera...
                  </div>
                )}
              </div>
            </div>

            <div className="lobby-players" id="lobby-player-list">
              {room.players.map((p) => (
                <div key={p.id} className={`lobby-player-card ${p.id === myId ? 'is-me' : ''}`}>
                  <CharacterPreview character={p.character} animState="run" size={72} scale={1.1} />
                  <div className="lp-info">
                    <strong>
                      {p.nickname} {p.id === myId ? '(Tú)' : ''}
                    </strong>
                    <span>
                      {CHARACTERS[p.character].name}
                      {p.isHost ? ' · Anfitrión' : ''}
                    </span>
                  </div>
                  {isHost && p.id !== myId && (
                    <button
                      type="button"
                      id={`btn-kick-${p.id}`}
                      className="btn-danger-soft btn-kick"
                      onClick={() =>
                        clientRef.current?.send({ type: 'kick', targetPlayerId: p.id })
                      }
                    >
                      Expulsar
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="lobby-customize">
              <div className="field-group" style={{ marginBottom: 0 }}>
                <span className="field-label">Cambiar tu personaje</span>
                <div className="scenario-pills">
                  {CHARACTER_ORDER.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className={`scenario-pill ${meInRoom?.character === id ? 'is-selected' : ''}`}
                      onClick={() => {
                        setCharacter(id);
                        clientRef.current?.send({
                          type: 'update_character',
                          character: id,
                        });
                      }}
                    >
                      {CHARACTERS[id].name}
                    </button>
                  ))}
                </div>
              </div>

              {isHost && (
                <div className="field-group" style={{ marginBottom: 0 }}>
                  <span className="field-label">Escenario (solo anfitrión)</span>
                  <div className="scenario-pills">
                    <button
                      type="button"
                      className={`scenario-pill ${room.scenarioChoice === 'rotate' ? 'is-selected' : ''}`}
                      onClick={() =>
                        clientRef.current?.send({
                          type: 'update_scenario',
                          scenarioChoice: 'rotate',
                        })
                      }
                    >
                      🔄 Rotar
                    </button>
                    {SCENARIO_ORDER.map((id) => (
                      <button
                        key={id}
                        type="button"
                        className={`scenario-pill ${room.scenarioChoice === id ? 'is-selected' : ''}`}
                        onClick={() =>
                          clientRef.current?.send({
                            type: 'update_scenario',
                            scenarioChoice: id,
                          })
                        }
                      >
                        {SCENARIO_ICON[id]} {SCENARIOS[id].name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {phase !== 'menu' && phase !== 'lobby' && (
          <section className="game-layout" aria-label="Carrera en vivo">
            {/* HUD superior */}
            <div className="hud-bar">
              <div className="hud-stat">
                <span className="hud-label">Ronda</span>
                <strong id="hud-round" className="hud-value">
                  {round}/{TOTAL_ROUNDS}
                </strong>
              </div>
              <div className="hud-stat">
                <span className="hud-label">Escenario</span>
                <strong className="hud-value">
                  {SCENARIO_ICON[activeScenario]} {SCENARIOS[activeScenario].name}
                </strong>
              </div>
              <div className="hud-stat">
                <span className="hud-label">Tiempo</span>
                <strong id="hud-timer" className={`hud-value ${timeLeft < 10 && phase === 'racing' ? 'is-urgent' : ''}`}>
                  {formatTime(timeLeft)}
                </strong>
              </div>
              <div className="hud-progress-wrap">
                <div className="hud-progress-top">
                  <span className="hud-label">Camino a la bandera</span>
                  <span className="hud-label">{Math.round(hudProgress * 100)}%</span>
                </div>
                <div className="hud-progress-track">
                  <div
                    className="hud-progress-fill"
                    style={{ width: `${Math.round(hudProgress * 100)}%` }}
                  />
                </div>
              </div>
              <div className="hud-stat">
                <span className="hud-label">Puntos</span>
                <strong id="hud-score" className="hud-value hud-score">
                  {totalScore}
                </strong>
              </div>
            </div>

            {/* Marcador en vivo para multijugador */}
            {mode === 'multi' && room && (
              <div className="mp-strip" aria-label="Marcador de la sala">
                {rankedPlayers.map((p) => {
                  const finished = room.finishedPlayerIds.includes(p.id);
                  return (
                    <span
                      key={p.id}
                      className={`mp-chip ${p.id === myId ? 'is-me' : ''} ${finished ? 'is-done' : ''}`}
                    >
                      {finished ? '✓ ' : ''}
                      <strong>{p.nickname}</strong> · {p.score} pts
                    </span>
                  );
                })}
              </div>
            )}

            {/* Canvas principal con superposiciones */}
            <div className="canvas-wrapper">
              <GameCanvas
                phase={phase}
                roundKey={roundKey}
                scenario={activeScenario}
                character={meInRoom?.character ?? character}
                nickname={safeNickname}
                obstacles={obstacles}
                lastPlacedId={lastPlacedId}
                selectedObstacleType={selectedObstacleType}
                showTouchControls={showTouchControls}
                remoteSnapshots={mode === 'multi' ? remoteSnapshots : undefined}
                remoteMeta={mode === 'multi' ? remoteMeta : undefined}
                localPlayerId={mode === 'multi' ? myId : null}
                onSendPosition={mode === 'multi' ? handleSendPosition : undefined}
                onToggleMute={toggleMute}
                onHudUpdate={handleHudUpdate}
                onRoundFinish={handleRoundFinish}
                onRoundTimeout={handleRoundTimeout}
                onPlaceSelect={handlePlaceSelect}
              />

              {phase === 'countdown' && (
                <div className="stage-overlay countdown-overlay" aria-live="polite">
                  <span className="countdown-label">Ronda {round} · {SCENARIOS[activeScenario].name}</span>
                  <strong className="countdown-number">{countdown}</strong>
                  <span className="countdown-tip">Prepárate para saltar hasta la meta</span>
                </div>
              )}

              {phase === 'racing' && (hudDizzy || hudMud || (mode === 'multi' && mpLocalFinished)) && (
                <div className="status-toast" aria-live="polite">
                  {mode === 'multi' && mpLocalFinished
                    ? '🎉 ¡Llegaste! Esperando a los demás...'
                    : hudDizzy
                      ? '💫 ¡Mareado!'
                      : '💧 ¡Lodo pegajoso!'}
                </div>
              )}

              {phase === 'round_end' && mode === 'solo' && currentSummary && (
                <div className="stage-overlay card-overlay" role="dialog" aria-label="Resumen de la ronda">
                  <div className="modal-card">
                    <span className="eyebrow">Ronda {currentSummary.round} de {TOTAL_ROUNDS}</span>
                    <h2 className="modal-title">
                      {currentSummary.finished
                        ? '¡Llegaste a la meta!'
                        : 'Nadie llegó a tiempo'}
                    </h2>

                    {currentSummary.finished ? (
                      <div className="score-grid">
                        <div className="score-cell">
                          <span>Tiempo</span>
                          <strong>{formatTime(currentSummary.finishTime ?? 0)}</strong>
                        </div>
                        <div className="score-cell">
                          <span>Por llegar</span>
                          <strong>+{currentSummary.finishPoints}</strong>
                        </div>
                        <div className="score-cell">
                          <span>Por rapidez</span>
                          <strong>+{currentSummary.speedPoints}</strong>
                        </div>
                        <div className="score-cell is-total">
                          <span>Total ronda</span>
                          <strong>+{currentSummary.totalRoundPoints}</strong>
                        </div>
                      </div>
                    ) : (
                      <div className="nobody-box">
                        <p>Esta ronda suma <strong>0 puntos</strong>.</p>
                        {currentSummary.removedObstacleName ? (
                          <p id="removed-obstacle-notice" className="removed-notice">
                            Como nadie llegó, se quitó el último obstáculo colocado:{' '}
                            <strong>{currentSummary.removedObstacleName}</strong>.
                          </p>
                        ) : (
                          <p className="removed-notice">
                            Aún no había obstáculos colocados por jugadores para quitar.
                          </p>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      id="btn-go-place"
                      className="btn-primary"
                      onClick={() => setPhase('placing')}
                    >
                      Colocar un obstáculo para la Ronda {round + 1}
                    </button>
                  </div>
                </div>
              )}

              {phase === 'round_end' && mode === 'multi' && room && (
                <div className="stage-overlay card-overlay" role="dialog" aria-label="Resultados de ronda">
                  <div className="modal-card">
                    <span className="eyebrow">Ronda {round} de {TOTAL_ROUNDS}</span>
                    <h2 className="modal-title">
                      {mpRoundRemoved
                        ? 'Nadie llegó a tiempo'
                        : '¡Fin de la ronda!'}
                    </h2>
                    {mpRoundRemoved && (
                      <div className="nobody-box">
                        <p id="removed-obstacle-notice" className="removed-notice">
                          Se quitó el último obstáculo colocado: <strong>{mpRoundRemoved}</strong>.
                        </p>
                      </div>
                    )}
                    <div className="round-history">
                      {rankedPlayers.map((p) => {
                        const rs = mpRoundSummaries?.[p.id];
                        const gained = rs ? rs.finishPoints + rs.speedPoints : 0;
                        return (
                          <div key={p.id} className="history-row">
                            <span>{p.nickname}</span>
                            <span>+{gained} pts esta ronda</span>
                            <strong>{p.score} pts</strong>
                          </div>
                        );
                      })}
                    </div>
                    <p className="phase-note">En unos segundos podrás colocar tu obstáculo...</p>
                  </div>
                </div>
              )}

              {phase === 'podium' && (
                <div className="stage-overlay card-overlay" role="dialog" aria-label="Podio final">
                  <div className="modal-card podium-card">
                    <span className="eyebrow">The Republic of Furrys proclama a</span>
                    <h2 className="podium-title">
                      {mode === 'multi' && mpWinner ? mpWinner.nickname : safeNickname}
                    </h2>
                    <div className="president-ribbon">🏅 Presidente de la pista 🏅</div>

                    <div className="podium-hero">
                      <CharacterPreview
                        character={mode === 'multi' && mpWinner ? mpWinner.character : character}
                        animState="celebrate"
                        size={128}
                        scale={1.85}
                      />
                      <div className="podium-score-box">
                        <span>Puntuación total</span>
                        <strong id="final-score">
                          {mode === 'multi' && mpWinner ? mpWinner.score : totalScore} pts
                        </strong>
                        <small>
                          {CHARACTERS[mode === 'multi' && mpWinner ? mpWinner.character : character].name} · {TOTAL_ROUNDS} rondas completadas
                        </small>
                      </div>
                    </div>

                    {mode === 'solo' ? (
                      <div className="round-history">
                        {summaries.map((s) => (
                          <div key={s.round} className="history-row">
                            <span>R{s.round} · {SCENARIOS[s.scenario].name}</span>
                            <span>
                              {s.finished
                                ? `${formatTime(s.finishTime ?? 0)}`
                                : 'Sin llegada'}
                            </span>
                            <strong>+{s.totalRoundPoints} pts</strong>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="round-history">
                        {rankedPlayers.map((p, idx) => (
                          <div key={p.id} className="history-row">
                            <span>#{idx + 1} · {p.nickname}</span>
                            <span>{CHARACTERS[p.character].name}</span>
                            <strong>{p.score} pts</strong>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="podium-actions">
                      {mode === 'solo' ? (
                        <button
                          type="button"
                          id="btn-play-again"
                          className="btn-primary"
                          onClick={startNewSoloGame}
                        >
                          Jugar otra carrera
                        </button>
                      ) : isHost ? (
                        <button
                          type="button"
                          id="btn-play-again"
                          className="btn-primary"
                          onClick={() => clientRef.current?.send({ type: 'play_again' })}
                        >
                          Volver a la sala
                        </button>
                      ) : (
                        <span className="phase-note">Esperando al anfitrión...</span>
                      )}
                      <button
                        type="button"
                        id="btn-change-character"
                        className="btn-soft"
                        onClick={() => {
                          disconnectMulti();
                          setPhase('menu');
                        }}
                      >
                        Menú principal
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Panel inferior según fase */}
            {phase === 'racing' && (
              <div className="race-footer">
                <span className="seed-tag">
                  Semilla #{seed} · {obstacles.length} obstáculos en pista
                </span>
                {mode === 'solo' && (
                  <div className="race-footer-actions">
                    <button
                      type="button"
                      id="btn-restart-round"
                      className="btn-soft"
                      onClick={() => {
                        setRoundKey((k) => k + 1);
                        startLocalCountdown();
                      }}
                    >
                      Reiniciar ronda
                    </button>
                    <button
                      type="button"
                      id="btn-give-up-round"
                      className="btn-danger-soft"
                      onClick={handleRoundTimeout}
                    >
                      🏳️ No llego (terminar ronda)
                    </button>
                  </div>
                )}
              </div>
            )}

            {phase === 'placing' && (
              <section className="placement-panel" aria-label="Colocar obstáculo">
                <div className="placement-header">
                  <div>
                    <h3>
                      {mode === 'multi' && mpPlacedDone
                        ? '¡Obstáculo colocado! Esperando a los demás...'
                        : `Elige y coloca 1 obstáculo para la Ronda ${round + 1}`}
                    </h3>
                    <p>
                      {mode === 'multi' && room
                        ? `Colocados: ${room.placedPlayerIds.length}/${room.players.length} · Tiempo restante: ${placeTimeLeft} s`
                        : 'Mueve el ratón o toca la pista para elegir el sitio. Arrastra o usa la barra para desplazarte.'}
                    </p>
                  </div>
                  {!(mode === 'multi' && mpPlacedDone) && (
                    <div className={`validation-badge ${pendingValidation.valid ? 'is-valid' : 'is-invalid'}`}>
                      {pendingValidation.valid
                        ? '✓ Posición libre'
                        : `✕ ${pendingValidation.reason}`}
                    </div>
                  )}
                </div>

                {!(mode === 'multi' && mpPlacedDone) && (
                  <>
                    <div className="obstacle-picker" role="group" aria-label="Tipos de obstáculos">
                      {OBSTACLE_ORDER.map((type) => {
                        const def = OBSTACLE_DEFS[type];
                        const active = selectedObstacleType === type;
                        return (
                          <button
                            key={type}
                            type="button"
                            id={`btn-obs-${type}`}
                            className={`obstacle-btn ${active ? 'is-selected' : ''}`}
                            onClick={() => {
                              setSelectedObstacleType(type);
                              soundEngine.tick();
                            }}
                          >
                            <span className="obs-icon" aria-hidden="true">
                              {OBSTACLE_ICON[type]}
                            </span>
                            <strong>{def.name}</strong>
                            <small>{def.hint}</small>
                          </button>
                        );
                      })}
                    </div>

                    <div className="placement-actions">
                      {mode === 'solo' && (
                        <button
                          type="button"
                          id="btn-skip-place"
                          className="btn-soft"
                          onClick={skipObstacleAndNextRound}
                        >
                          Saltar y empezar Ronda {round + 1}
                        </button>
                      )}
                      <button
                        type="button"
                        id="btn-confirm-place"
                        className="btn-primary"
                        disabled={!pendingValidation.valid}
                        onClick={confirmObstacleAndNextRound}
                      >
                        Colocar {OBSTACLE_DEFS[selectedObstacleType].name}
                        {mode === 'solo' ? ` y empezar Ronda ${round + 1}` : ''}
                      </button>
                    </div>
                  </>
                )}
              </section>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
