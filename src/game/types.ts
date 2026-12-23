export type CharacterId =
  | 'fox'
  | 'wolf'
  | 'cat'
  | 'raccoon'
  | 'rabbit'
  | 'owl';

export type ScenarioId = 'forest' | 'snow' | 'city';

export type ScenarioChoice = ScenarioId | 'rotate';

export type ObstacleType =
  | 'log'
  | 'mud'
  | 'yarn'
  | 'branch'
  | 'pit'
  | 'mushroom';

export type PlayerAnimState =
  | 'run'
  | 'jump'
  | 'fall'
  | 'celebrate'
  | 'dizzy';

export type GamePhase =
  | 'menu'
  | 'lobby'
  | 'countdown'
  | 'racing'
  | 'placing'
  | 'round_end'
  | 'podium';

export interface CharacterDef {
  id: CharacterId;
  name: string;
  tagline: string;
  primary: string;
  secondary: string;
  belly: string;
  accent: string;
  earInner: string;
  nose: string;
  eye: string;
}

export interface ScenarioDef {
  id: ScenarioId;
  name: string;
  description: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  groundTop: string;
  groundEdge: string;
  groundBody: string;
  groundDetail: string;
  accentColor: string;
}

export interface ObstacleDef {
  type: ObstacleType;
  name: string;
  hint: string;
  width: number;
  height: number;
  footprintWidth: number;
  isHazard: boolean;
}

export interface Obstacle {
  id: string;
  type: ObstacleType;
  x: number;
  placedBy?: string;
  roundPlaced: number;
  seedOffset: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface InputState {
  left: boolean;
  right: boolean;
  jumpHeld: boolean;
  jumpPressed: boolean;
}

export interface PlayerPhysicsState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  grounded: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  animState: PlayerAnimState;
  animTime: number;
  dizzyTimer: number;
  invulnTimer: number;
  finished: boolean;
  finishTime: number | null;
  respawnFlash: number;
  mudSlowed: boolean;
  lastSafeX: number;
  squashX: number;
  squashY: number;
  wasInMud: boolean;
}

export interface RoundSummary {
  round: number;
  scenario: ScenarioId;
  finished: boolean;
  finishTime: number | null;
  finishPoints: number;
  speedPoints: number;
  totalRoundPoints: number;
  removedObstacleName: string | null;
  placedObstacleName: string | null;
  nobodyFinished: boolean;
}

export interface PlacementValidation {
  valid: boolean;
  reason?: string;
}

// ============================================================
// Contratos de red Multijugador (2–8 jugadores)
// El cliente ejecuta física y colisiones; el servidor (Render)
// gestiona sala, nivel (semilla + obstáculos), puntos y reenvía
// posiciones (~10 Hz) en memoria. Upstash Redis persiste salas
// con borrado automático a las 2 horas (7200 s).
// ============================================================

export interface RoomPlayer {
  id: string;
  nickname: string;
  character: CharacterId;
  score: number;
  isHost: boolean;
  connected: boolean;
}

export interface RemotePlayerSnapshot {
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

export interface RemotePlayerRenderItem {
  id: string;
  nickname: string;
  character: CharacterId;
  x: number;
  y: number;
  facing: 1 | -1;
  animState: PlayerAnimState;
  animTime: number;
  finished: boolean;
}

export interface RoomState {
  code: string;
  scenario: ScenarioId;
  scenarioChoice: ScenarioChoice;
  seed: number;
  round: number;
  totalRounds: number;
  phase: 'lobby' | 'countdown' | 'racing' | 'placing' | 'podium';
  obstacles: Obstacle[];
  players: RoomPlayer[];
  placedPlayerIds: string[];
  finishedPlayerIds: string[];
  roundStartedAt: number | null;
  placementDeadline: number | null;
  lastRemovedObstacleName: string | null;
  winnerId: string | null;
  expiresAt: number;
}

export type ClientToServerMsg =
  | { type: 'create_room'; nickname: string; character: CharacterId; scenarioChoice: ScenarioChoice }
  | { type: 'join_room'; code: string; nickname: string; character: CharacterId }
  | { type: 'update_character'; character: CharacterId }
  | { type: 'update_scenario'; scenarioChoice: ScenarioChoice }
  | { type: 'start_game'; scenarioChoice?: ScenarioChoice }
  | { type: 'play_again' }
  | { type: 'pos'; x: number; y: number; vx: number; vy: number; facing: 1 | -1; animState: PlayerAnimState }
  | { type: 'finish'; finishTime: number }
  | { type: 'place_obstacle'; obstacleType: ObstacleType; x: number }
  | { type: 'kick'; targetPlayerId: string }
  | { type: 'leave_room' }
  | { type: 'ping'; t: number };

export type ServerToClientMsg =
  | { type: 'room_state'; room: RoomState; yourId: string }
  | { type: 'round_start'; round: number; scenario: ScenarioId; seed: number; obstacles: Obstacle[]; startAt: number }
  | { type: 'pos_broadcast'; snapshots: RemotePlayerSnapshot[] }
  | { type: 'player_finished'; playerId: string; finishTime: number; finishPoints: number; speedPoints: number }
  | { type: 'round_end'; removedObstacleId: string | null; removedObstacleName: string | null; summaries: Record<string, { finishPoints: number; speedPoints: number }> }
  | { type: 'kicked'; reason: string }
  | { type: 'error'; message: string }
  | { type: 'pong'; t: number };
