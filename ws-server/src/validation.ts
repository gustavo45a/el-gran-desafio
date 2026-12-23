export type CharacterId = 'fox' | 'wolf' | 'cat' | 'raccoon' | 'rabbit' | 'owl';
export type ScenarioId = 'forest' | 'snow' | 'city';
export type ScenarioChoice = ScenarioId | 'rotate';
export type ObstacleType = 'log' | 'mud' | 'yarn' | 'branch' | 'pit' | 'mushroom';
export type PlayerAnimState = 'run' | 'jump' | 'fall' | 'celebrate' | 'dizzy';

export interface Obstacle {
  id: string;
  type: ObstacleType;
  x: number;
  placedBy?: string;
  roundPlaced: number;
  seedOffset: number;
}

export interface PlacementValidation {
  valid: boolean;
  reason?: string;
}

export const START_X = 120;
export const FINISH_X = 3440;
export const TRACK_LENGTH = 3600;
export const PLACEMENT_MIN_X = 420;
export const PLACEMENT_MAX_X = 3200;
export const ROUND_TIME_LIMIT = 45;
export const TOTAL_ROUNDS = 5;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const ROOM_TTL_SECONDS = 7200; // 2 horas

export const CONSERVATIVE_JUMP_REACH = 195;
export const MIN_GAP_BETWEEN_PITS = 105;
export const MIN_MUD_TO_PIT = 90;
export const MIN_LOG_TO_PIT = 75;
export const MIN_OBSTACLE_SPACING = 34;

export const CHARACTER_SET = new Set<CharacterId>([
  'fox',
  'wolf',
  'cat',
  'raccoon',
  'rabbit',
  'owl',
]);

export const SCENARIO_ORDER: ScenarioId[] = ['forest', 'snow', 'city'];
export const SCENARIO_CHOICE_SET = new Set<ScenarioChoice>([
  'rotate',
  'forest',
  'snow',
  'city',
]);

export const OBSTACLE_NAMES: Record<ObstacleType, string> = {
  log: 'Tronco',
  mud: 'Charco de lodo',
  yarn: 'Bola de estambre',
  branch: 'Rama móvil',
  pit: 'Hueco',
  mushroom: 'Trampolín de hongo',
};

export const OBSTACLE_WIDTHS: Record<ObstacleType, { width: number; footprint: number }> = {
  log: { width: 76, footprint: 76 },
  mud: { width: 150, footprint: 150 },
  yarn: { width: 48, footprint: 210 },
  branch: { width: 96, footprint: 96 },
  pit: { width: 118, footprint: 118 },
  mushroom: { width: 68, footprint: 68 },
};

export const OBSTACLE_SET = new Set<ObstacleType>([
  'log',
  'mud',
  'yarn',
  'branch',
  'pit',
  'mushroom',
]);

export const ANIM_SET = new Set<PlayerAnimState>([
  'run',
  'jump',
  'fall',
  'celebrate',
  'dizzy',
]);

export function sanitizeNickname(raw: unknown): string {
  if (typeof raw !== 'string') return 'Corredor';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'Corredor';
}

export function sanitizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  return code.length === 5 ? code : null;
}

export function sanitizeCharacter(raw: unknown): CharacterId {
  if (typeof raw === 'string' && CHARACTER_SET.has(raw as CharacterId)) {
    return raw as CharacterId;
  }
  return 'fox';
}

export function sanitizeScenarioChoice(raw: unknown): ScenarioChoice {
  if (typeof raw === 'string' && SCENARIO_CHOICE_SET.has(raw as ScenarioChoice)) {
    return raw as ScenarioChoice;
  }
  return 'rotate';
}

export function isFiniteInRange(val: unknown, min: number, max: number): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max;
}

export function resolveScenario(choice: ScenarioChoice, round: number): ScenarioId {
  if (choice !== 'rotate') return choice;
  return SCENARIO_ORDER[(Math.max(1, round) - 1) % SCENARIO_ORDER.length];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getFootprint(obs: Pick<Obstacle, 'type' | 'x'>) {
  const fw = OBSTACLE_WIDTHS[obs.type].footprint;
  return { left: obs.x, right: obs.x + fw };
}

export function isTrackNavigable(obstacles: Obstacle[]): boolean {
  const sorted = [...obstacles].sort((a, b) => a.x - b.x);
  const pits = sorted.filter((o) => o.type === 'pit');
  const logs = sorted.filter((o) => o.type === 'log');
  const muds = sorted.filter((o) => o.type === 'mud');

  if (pits.length > 0 && OBSTACLE_WIDTHS.pit.width > CONSERVATIVE_JUMP_REACH) {
    return false;
  }

  for (let i = 0; i < pits.length - 1; i++) {
    const endA = pits[i].x + OBSTACLE_WIDTHS.pit.width;
    const startB = pits[i + 1].x;
    if (startB - endA < MIN_GAP_BETWEEN_PITS) return false;
  }

  for (const mud of muds) {
    const mudEnd = mud.x + OBSTACLE_WIDTHS.mud.width;
    for (const pit of pits) {
      const dist = pit.x - mudEnd;
      if (dist >= -OBSTACLE_WIDTHS.mud.width && dist < MIN_MUD_TO_PIT) return false;
      if (mud.x < pit.x + OBSTACLE_WIDTHS.pit.width && mudEnd > pit.x) return false;
    }
  }

  for (const log of logs) {
    const logEnd = log.x + OBSTACLE_WIDTHS.log.width;
    for (const pit of pits) {
      const pitEnd = pit.x + OBSTACLE_WIDTHS.pit.width;
      const beforeGap = pit.x - logEnd;
      const afterGap = log.x - pitEnd;
      if (beforeGap > -OBSTACLE_WIDTHS.log.width && beforeGap < MIN_LOG_TO_PIT && afterGap < 0) {
        return false;
      }
      if (afterGap >= 0 && afterGap < MIN_LOG_TO_PIT * 0.7) return false;
    }
  }

  let reach = START_X + CONSERVATIVE_JUMP_REACH;
  const solidBlocks = sorted
    .filter((o) => o.type === 'pit' || o.type === 'log')
    .map((o) => ({
      start: o.x,
      end: o.x + OBSTACLE_WIDTHS[o.type].width,
      type: o.type,
    }));

  let groundCursor = START_X;
  for (const blk of solidBlocks) {
    if (blk.start > reach) {
      groundCursor = blk.start;
      reach = groundCursor + CONSERVATIVE_JUMP_REACH;
    }
    if (blk.type === 'pit') {
      if (blk.end - blk.start > CONSERVATIVE_JUMP_REACH) return false;
      groundCursor = blk.end;
      reach = groundCursor + CONSERVATIVE_JUMP_REACH;
    } else if (blk.start <= reach) {
      groundCursor = blk.end;
      reach = groundCursor + CONSERVATIVE_JUMP_REACH;
    } else {
      return false;
    }
  }

  return reach >= FINISH_X || groundCursor < FINISH_X;
}

export function validateObstaclePlacement(
  candidate: Pick<Obstacle, 'type' | 'x'>,
  existing: Obstacle[]
): PlacementValidation {
  if (!OBSTACLE_SET.has(candidate.type)) {
    return { valid: false, reason: 'Tipo de obstáculo inválido.' };
  }
  if (!Number.isFinite(candidate.x)) {
    return { valid: false, reason: 'Posición inválida.' };
  }

  const fp = getFootprint(candidate);
  if (fp.left < PLACEMENT_MIN_X) {
    return { valid: false, reason: 'Demasiado cerca de la salida (zona segura).' };
  }
  if (fp.right > PLACEMENT_MAX_X) {
    return { valid: false, reason: 'Demasiado cerca de la meta (zona segura).' };
  }

  for (const other of existing) {
    const ofp = getFootprint(other);
    const buffer =
      candidate.type === 'pit' || other.type === 'pit'
        ? Math.max(MIN_OBSTACLE_SPACING, 48)
        : MIN_OBSTACLE_SPACING;

    if (fp.left < ofp.right + buffer && fp.right > ofp.left - buffer) {
      return {
        valid: false,
        reason: `Muy cerca de ${OBSTACLE_NAMES[other.type].toLowerCase()}.`,
      };
    }

    if (candidate.type === 'pit' && other.type === 'pit') {
      const dist = fp.left >= ofp.right ? fp.left - ofp.right : ofp.left - fp.right;
      if (dist < MIN_GAP_BETWEEN_PITS) {
        return { valid: false, reason: 'No se pueden pegar dos huecos: bloquea el salto.' };
      }
    }

    if (
      (candidate.type === 'mud' && other.type === 'pit') ||
      (candidate.type === 'pit' && other.type === 'mud')
    ) {
      const mudFp = candidate.type === 'mud' ? fp : ofp;
      const pitFp = candidate.type === 'pit' ? fp : ofp;
      if (pitFp.left >= mudFp.right && pitFp.left - mudFp.right < MIN_MUD_TO_PIT) {
        return { valid: false, reason: 'El lodo antes de un hueco impediría saltar.' };
      }
    }

    if (
      (candidate.type === 'log' && other.type === 'pit') ||
      (candidate.type === 'pit' && other.type === 'log')
    ) {
      const logFp = candidate.type === 'log' ? fp : ofp;
      const pitFp = candidate.type === 'pit' ? fp : ofp;
      if (pitFp.left >= logFp.right && pitFp.left - logFp.right < MIN_LOG_TO_PIT) {
        return { valid: false, reason: 'Un tronco pegado antes de un hueco bloquea el despegue.' };
      }
    }
  }

  const simulated: Obstacle[] = [
    ...existing,
    { id: '__c__', type: candidate.type, x: candidate.x, roundPlaced: 0, seedOffset: 0 },
  ];
  if (!isTrackNavigable(simulated)) {
    return { valid: false, reason: 'Esta posición bloquearía el camino hacia la meta.' };
  }

  return { valid: true };
}

export function generateBaseObstacles(seed: number): Obstacle[] {
  const rand = mulberry32(seed);
  const template: ObstacleType[] = ['log', 'mud', 'mushroom', 'pit', 'yarn', 'branch'];
  for (let i = template.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [template[i], template[j]] = [template[j], template[i]];
  }
  if (template[0] === 'pit') {
    const swapIdx = template.findIndex((t) => t === 'log' || t === 'mushroom');
    if (swapIdx > 0) [template[0], template[swapIdx]] = [template[swapIdx], template[0]];
  }

  const zoneStarts = [540, 960, 1400, 1840, 2320, 2760];
  const obstacles: Obstacle[] = [];

  for (let i = 0; i < template.length; i++) {
    const type = template[i];
    const base = zoneStarts[i];
    let placed = false;

    for (let attempt = 0; attempt < 8; attempt++) {
      const jitter = Math.round((rand() - 0.5) * 140);
      const x = Math.max(
        PLACEMENT_MIN_X + 20,
        Math.min(PLACEMENT_MAX_X - OBSTACLE_WIDTHS[type].footprint - 20, base + jitter)
      );
      if (validateObstaclePlacement({ type, x }, obstacles).valid) {
        obstacles.push({
          id: `base-${seed}-${i}`,
          type,
          x,
          roundPlaced: 0,
          seedOffset: Number((rand() * Math.PI * 2).toFixed(3)),
        });
        placed = true;
        break;
      }
    }

    if (!placed && validateObstaclePlacement({ type, x: base }, obstacles).valid) {
      obstacles.push({
        id: `base-${seed}-${i}`,
        type,
        x: base,
        roundPlaced: 0,
        seedOffset: Number((rand() * Math.PI * 2).toFixed(3)),
      });
    }
  }

  return obstacles;
}
