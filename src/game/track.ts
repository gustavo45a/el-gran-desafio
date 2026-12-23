import {
  BRANCH_BASE_OFFSET_Y,
  BRANCH_SPEED,
  BRANCH_SWING_AMP,
  CONSERVATIVE_JUMP_REACH,
  GROUND_Y,
  MIN_GAP_BETWEEN_PITS,
  MIN_LOG_TO_PIT,
  MIN_MUD_TO_PIT,
  MIN_OBSTACLE_SPACING,
  OBSTACLE_DEFS,
  PLACEMENT_MAX_X,
  PLACEMENT_MIN_X,
  START_X,
  FINISH_X,
  YARN_PATROL_RADIUS,
  YARN_RADIUS,
  YARN_SPEED,
} from './constants';
import type {
  Obstacle,
  ObstacleType,
  PlacementValidation,
  Rect,
} from './types';

/** PRNG determinista para compartir pistas entre clientes usando una sola semilla. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rango horizontal que ocupa un obstáculo en la pista (incluye patrulla de bola de estambre). */
export function getObstacleFootprint(obstacle: Pick<Obstacle, 'type' | 'x'>): {
  left: number;
  right: number;
  center: number;
} {
  const def = OBSTACLE_DEFS[obstacle.type];
  const left = obstacle.x;
  const right = obstacle.x + def.footprintWidth;
  return { left, right, center: (left + right) / 2 };
}

/** Posición exacta (rectángulo) de una bola de estambre en el instante roundTime. */
export function getYarnBallRect(obstacle: Obstacle, roundTime: number): Rect {
  const centerX =
    obstacle.x +
    OBSTACLE_DEFS.yarn.footprintWidth / 2 +
    Math.sin(roundTime * YARN_SPEED + obstacle.seedOffset) * YARN_PATROL_RADIUS;
  const centerY = GROUND_Y - YARN_RADIUS;
  return {
    x: centerX - YARN_RADIUS,
    y: centerY - YARN_RADIUS,
    w: YARN_RADIUS * 2,
    h: YARN_RADIUS * 2,
  };
}

/** Posición exacta (rectángulo) de una rama móvil en el instante roundTime. */
export function getBranchRect(obstacle: Obstacle, roundTime: number): Rect {
  const def = OBSTACLE_DEFS.branch;
  const centerY =
    GROUND_Y -
    BRANCH_BASE_OFFSET_Y +
    Math.sin(roundTime * BRANCH_SPEED + obstacle.seedOffset) * BRANCH_SWING_AMP;
  return {
    x: obstacle.x,
    y: centerY - def.height / 2,
    w: def.width,
    h: def.height,
  };
}

/** Rectángulo base de obstáculos estáticos (tronco, lodo, hueco, hongo). */
export function getStaticObstacleRect(obstacle: Obstacle): Rect {
  const def = OBSTACLE_DEFS[obstacle.type];
  if (obstacle.type === 'pit') {
    return {
      x: obstacle.x,
      y: GROUND_Y,
      w: def.width,
      h: def.height,
    };
  }
  return {
    x: obstacle.x,
    y: GROUND_Y - def.height,
    w: def.width,
    h: def.height,
  };
}

/** Convierte una coordenada X de centro (por clic/cursor) a X izquierda de colocación. */
export function centerToObstacleX(type: ObstacleType, centerX: number): number {
  return Math.round(centerX - OBSTACLE_DEFS[type].footprintWidth / 2);
}

/**
 * Comprueba que el recorrido completo desde START_X hasta FINISH_X siga siendo
 * navegable sin cadenas de huecos ni cuellos de botella imposibles.
 */
export function isTrackNavigable(obstacles: Obstacle[]): boolean {
  const sorted = [...obstacles].sort((a, b) => a.x - b.x);
  const pits = sorted.filter((o) => o.type === 'pit');
  const logs = sorted.filter((o) => o.type === 'log');
  const muds = sorted.filter((o) => o.type === 'mud');

  // Ningún hueco puede ser más ancho que el salto normal conservador
  if (pits.length > 0 && OBSTACLE_DEFS.pit.width > CONSERVATIVE_JUMP_REACH) {
    return false;
  }

  // Dos huecos deben tener suficiente suelo firme entre ambos para tomar impulso
  for (let i = 0; i < pits.length - 1; i++) {
    const endA = pits[i].x + OBSTACLE_DEFS.pit.width;
    const startB = pits[i + 1].x;
    if (startB - endA < MIN_GAP_BETWEEN_PITS) return false;
  }

  // El lodo frena la velocidad de despegue: no puede terminar justo antes de un hueco
  for (const mud of muds) {
    const mudEnd = mud.x + OBSTACLE_DEFS.mud.width;
    for (const pit of pits) {
      const dist = pit.x - mudEnd;
      if (dist >= -OBSTACLE_DEFS.mud.width && dist < MIN_MUD_TO_PIT) {
        return false;
      }
      if (mud.x < pit.x + OBSTACLE_DEFS.pit.width && mudEnd > pit.x) {
        return false;
      }
    }
  }

  // Ningún tronco sólido pegado al borde de despegue o aterrizaje de un hueco
  for (const log of logs) {
    const logEnd = log.x + OBSTACLE_DEFS.log.width;
    for (const pit of pits) {
      const pitEnd = pit.x + OBSTACLE_DEFS.pit.width;
      const beforeGap = pit.x - logEnd;
      const afterGap = log.x - pitEnd;
      if (beforeGap > -OBSTACLE_DEFS.log.width && beforeGap < MIN_LOG_TO_PIT) {
        if (afterGap < 0) return false;
      }
      if (afterGap >= 0 && afterGap < MIN_LOG_TO_PIT * 0.7) {
        return false;
      }
    }
  }

  // Barrido 1D de alcanzabilidad: agrupa huecos/troncos muy cercanos y verifica cruce
  let reach = START_X + CONSERVATIVE_JUMP_REACH;
  const solidBlocks = sorted
    .filter((o) => o.type === 'pit' || o.type === 'log')
    .map((o) => ({
      start: o.x,
      end: o.x + OBSTACLE_DEFS[o.type].width,
      type: o.type,
    }));

  let groundCursor = START_X;
  for (const blk of solidBlocks) {
    if (blk.start > reach) {
      groundCursor = blk.start;
      reach = groundCursor + CONSERVATIVE_JUMP_REACH;
    }
    if (blk.type === 'pit') {
      const span = blk.end - blk.start;
      if (span > CONSERVATIVE_JUMP_REACH) return false;
      groundCursor = blk.end;
      reach = groundCursor + CONSERVATIVE_JUMP_REACH;
    } else {
      // Un tronco se puede usar de plataforma si se alcanza
      if (blk.start <= reach) {
        groundCursor = blk.end;
        reach = groundCursor + CONSERVATIVE_JUMP_REACH;
      } else {
        return false;
      }
    }
  }

  return reach >= FINISH_X || groundCursor < FINISH_X;
}

/** Valida si un obstáculo candidato puede colocarse en la pista sin bloquearla. */
export function validateObstaclePlacement(
  candidate: Pick<Obstacle, 'type' | 'x'>,
  existing: Obstacle[]
): PlacementValidation {
  const fp = getObstacleFootprint(candidate);

  if (fp.left < PLACEMENT_MIN_X) {
    return {
      valid: false,
      reason: 'Demasiado cerca de la salida (zona segura).',
    };
  }
  if (fp.right > PLACEMENT_MAX_X) {
    return {
      valid: false,
      reason: 'Demasiado cerca de la meta (zona segura).',
    };
  }

  for (const other of existing) {
    const ofp = getObstacleFootprint(other);
    const buffer =
      candidate.type === 'pit' || other.type === 'pit'
        ? Math.max(MIN_OBSTACLE_SPACING, 48)
        : MIN_OBSTACLE_SPACING;

    if (fp.left < ofp.right + buffer && fp.right > ofp.left - buffer) {
      return {
        valid: false,
        reason: `Muy cerca de ${OBSTACLE_DEFS[other.type].name.toLowerCase()}.`,
      };
    }

    if (candidate.type === 'pit' && other.type === 'pit') {
      const dist =
        fp.left >= ofp.right ? fp.left - ofp.right : ofp.left - fp.right;
      if (dist < MIN_GAP_BETWEEN_PITS) {
        return {
          valid: false,
          reason: 'No se pueden pegar dos huecos: bloquea el salto.',
        };
      }
    }

    if (
      (candidate.type === 'mud' && other.type === 'pit') ||
      (candidate.type === 'pit' && other.type === 'mud')
    ) {
      const mudFp = candidate.type === 'mud' ? fp : ofp;
      const pitFp = candidate.type === 'pit' ? fp : ofp;
      if (pitFp.left >= mudFp.right && pitFp.left - mudFp.right < MIN_MUD_TO_PIT) {
        return {
          valid: false,
          reason: 'El lodo antes de un hueco impediría saltar.',
        };
      }
    }

    if (
      (candidate.type === 'log' && other.type === 'pit') ||
      (candidate.type === 'pit' && other.type === 'log')
    ) {
      const logFp = candidate.type === 'log' ? fp : ofp;
      const pitFp = candidate.type === 'pit' ? fp : ofp;
      if (pitFp.left >= logFp.right && pitFp.left - logFp.right < MIN_LOG_TO_PIT) {
        return {
          valid: false,
          reason: 'Un tronco pegado antes de un hueco bloquea el despegue.',
        };
      }
    }
  }

  const simulated: Obstacle[] = [
    ...existing,
    {
      id: '__candidate__',
      type: candidate.type,
      x: candidate.x,
      roundPlaced: 0,
      seedOffset: 0,
    },
  ];

  if (!isTrackNavigable(simulated)) {
    return {
      valid: false,
      reason: 'Esta posición bloquearía el camino hacia la meta.',
    };
  }

  return { valid: true };
}

/** Genera 6 obstáculos iniciales equilibrados (uno de cada tipo) a partir de una semilla. */
export function generateBaseObstacles(seed: number): Obstacle[] {
  const rand = mulberry32(seed);
  const template: ObstacleType[] = [
    'log',
    'mud',
    'mushroom',
    'pit',
    'yarn',
    'branch',
  ];

  // Mezcla determinista para variedad en cada partida
  for (let i = template.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [template[i], template[j]] = [template[j], template[i]];
  }

  // Asegura que el primer obstáculo no sea un hueco sorpresa inmediato
  if (template[0] === 'pit') {
    const swapIdx = template.findIndex((t) => t === 'log' || t === 'mushroom');
    if (swapIdx > 0) {
      [template[0], template[swapIdx]] = [template[swapIdx], template[0]];
    }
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
        Math.min(
          PLACEMENT_MAX_X - OBSTACLE_DEFS[type].footprintWidth - 20,
          base + jitter
        )
      );
      const check = validateObstaclePlacement({ type, x }, obstacles);
      if (check.valid) {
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

    if (!placed) {
      // Fallback seguro si el jitter chocó
      const check = validateObstaclePlacement({ type, x: base }, obstacles);
      if (check.valid) {
        obstacles.push({
          id: `base-${seed}-${i}`,
          type,
          x: base,
          roundPlaced: 0,
          seedOffset: Number((rand() * Math.PI * 2).toFixed(3)),
        });
      }
    }
  }

  return obstacles;
}
