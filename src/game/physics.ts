import {
  AIR_ACCEL,
  AIR_DRAG,
  COYOTE_MS,
  DIZZY_DURATION,
  FINISH_X,
  GROUND_ACCEL,
  GROUND_FRICTION,
  GROUND_Y,
  GRAVITY,
  INVULN_DURATION,
  JUMP_BUFFER_MS,
  JUMP_CUT_FACTOR,
  JUMP_VEL,
  MAX_FALL_SPEED,
  MAX_SPEED,
  MUD_JUMP_VEL,
  MUD_SPEED,
  MUSHROOM_VEL,
  OBSTACLE_DEFS,
  PLAYER_H,
  PLAYER_W,
  ROUND_TIME_LIMIT,
  START_X,
  TRACK_LENGTH,
  WORLD_HEIGHT,
} from './constants';
import { getBranchRect, getStaticObstacleRect, getYarnBallRect } from './track';
import type {
  InputState,
  Obstacle,
  PlayerPhysicsState,
  Rect,
  RemotePlayerSnapshot,
} from './types';

export interface PhysicsCallbacks {
  onJump?: () => void;
  onLand?: () => void;
  onBounce?: (x: number, y: number) => void;
  onMudSplash?: (x: number, y: number) => void;
  onBonk?: (x: number, y: number, kind: 'log' | 'yarn' | 'branch' | 'pit') => void;
  onFinish?: (finishTime: number) => void;
  onStepDust?: (x: number, y: number) => void;
}

export function createInitialPlayer(x: number = START_X): PlayerPhysicsState {
  return {
    x,
    y: GROUND_Y - PLAYER_H,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: true,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    animState: 'run',
    animTime: 0,
    dizzyTimer: 0,
    invulnTimer: 0,
    finished: false,
    finishTime: null,
    respawnFlash: 0,
    mudSlowed: false,
    lastSafeX: x,
    squashX: 1,
    squashY: 1,
    wasInMud: false,
  };
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

function circleIntersectsRect(
  cx: number,
  cy: number,
  r: number,
  rect: Rect
): boolean {
  const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < r * r;
}

function triggerDizzy(
  player: PlayerPhysicsState,
  knockVx: number,
  knockVy: number,
  kind: 'log' | 'yarn' | 'branch' | 'pit',
  cb?: PhysicsCallbacks
) {
  player.dizzyTimer = DIZZY_DURATION;
  player.invulnTimer = INVULN_DURATION + DIZZY_DURATION * 0.4;
  player.vx = knockVx;
  player.vy = knockVy;
  player.grounded = false;
  player.animState = 'dizzy';
  player.squashX = 1.24;
  player.squashY = 0.78;
  cb?.onBonk?.(player.x + PLAYER_W / 2, player.y + PLAYER_H / 2, kind);
}

function getSafeRespawnX(pitX: number, obstacles: Obstacle[]): number {
  let candidate = Math.max(START_X, pitX - 75);
  // Evita reaparecer dentro de otro hueco o tronco
  for (const obs of obstacles) {
    if (obs.type === 'pit') {
      const end = obs.x + OBSTACLE_DEFS.pit.width;
      if (candidate + PLAYER_W > obs.x && candidate < end) {
        candidate = Math.max(START_X, obs.x - 68);
      }
    }
  }
  return candidate;
}

export function stepPlayerPhysics(
  player: PlayerPhysicsState,
  input: InputState,
  obstacles: Obstacle[],
  roundTime: number,
  dt: number,
  cb?: PhysicsCallbacks
): void {
  player.animTime += dt;

  // Relajación suave de squash & stretch
  player.squashX += (1 - player.squashX) * Math.min(1, dt * 14);
  player.squashY += (1 - player.squashY) * Math.min(1, dt * 14);

  if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - dt);
  if (player.respawnFlash > 0) player.respawnFlash = Math.max(0, player.respawnFlash - dt);

  if (player.finished) {
    // Pequeños saltos de celebración en la meta
    player.vx *= Math.max(0, 1 - dt * 8);
    player.x += player.vx * dt;
    player.vy += GRAVITY * dt;
    player.y += player.vy * dt;
    if (player.y >= GROUND_Y - PLAYER_H) {
      player.y = GROUND_Y - PLAYER_H;
      player.vy = 0;
      player.grounded = true;
    }
    player.animState = 'celebrate';
    return;
  }

  // Temporizador de mareo
  const isDizzy = player.dizzyTimer > 0;
  if (isDizzy) {
    player.dizzyTimer = Math.max(0, player.dizzyTimer - dt);
  }

  // Temporizadores de salto (coyote + buffer)
  if (player.grounded) {
    player.coyoteTimer = COYOTE_MS / 1000;
  } else {
    player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
  }

  if (input.jumpPressed && !isDizzy) {
    player.jumpBufferTimer = JUMP_BUFFER_MS / 1000;
  } else {
    player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
  }

  // Comprobar si pisa lodo
  const feetRect: Rect = {
    x: player.x + 5,
    y: player.y + PLAYER_H - 12,
    w: PLAYER_W - 10,
    h: 14,
  };
  let inMud = false;
  for (const obs of obstacles) {
    if (obs.type !== 'mud') continue;
    const mudRect = getStaticObstacleRect(obs);
    if (rectsOverlap(feetRect, { ...mudRect, y: GROUND_Y - 12, h: 16 })) {
      inMud = true;
      break;
    }
  }
  player.mudSlowed = inMud && player.y + PLAYER_H >= GROUND_Y - 8;
  if (player.mudSlowed && !player.wasInMud && Math.abs(player.vx) > 20) {
    cb?.onMudSplash?.(player.x + PLAYER_W / 2, GROUND_Y);
  }
  player.wasInMud = player.mudSlowed;

  // Movimiento horizontal
  const maxSpeed = player.mudSlowed ? MUD_SPEED : MAX_SPEED;
  const accel = player.grounded ? GROUND_ACCEL : AIR_ACCEL;
  const friction = player.grounded ? GROUND_FRICTION : AIR_DRAG;

  if (!isDizzy) {
    const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (moveDir !== 0) {
      player.facing = moveDir > 0 ? 1 : -1;
      player.vx += moveDir * accel * dt;
      if (Math.abs(player.vx) > maxSpeed) {
        // Desacelera suavemente si acaba de entrar al lodo
        const excess = Math.abs(player.vx) - maxSpeed;
        const clamped = Math.max(maxSpeed, Math.abs(player.vx) - Math.max(excess, 600 * dt));
        player.vx = Math.sign(player.vx) * clamped;
      }
    } else {
      if (Math.abs(player.vx) <= friction * dt) {
        player.vx = 0;
      } else {
        player.vx -= Math.sign(player.vx) * friction * dt;
      }
    }
  } else {
    // Durante el mareo solo hay fricción
    if (Math.abs(player.vx) <= GROUND_FRICTION * 0.65 * dt) {
      player.vx = 0;
    } else {
      player.vx -= Math.sign(player.vx) * GROUND_FRICTION * 0.65 * dt;
    }
  }

  // Salto con coyote time y jump buffer
  if (!isDizzy && player.jumpBufferTimer > 0 && player.coyoteTimer > 0) {
    player.vy = player.mudSlowed ? MUD_JUMP_VEL : JUMP_VEL;
    player.grounded = false;
    player.coyoteTimer = 0;
    player.jumpBufferTimer = 0;
    player.squashX = 0.8;
    player.squashY = 1.24;
    cb?.onJump?.();
  }

  // Corte de salto variable al soltar la tecla
  if (!input.jumpHeld && player.vy < -180 && !isDizzy) {
    player.vy *= Math.pow(JUMP_CUT_FACTOR, dt * 8);
  }

  // Gravedad
  player.vy = Math.min(MAX_FALL_SPEED, player.vy + GRAVITY * dt);

  const prevX = player.x;
  const prevBottom = player.y + PLAYER_H;
  const wasGrounded = player.grounded;

  // Paso horizontal + colisión lateral con troncos
  player.x += player.vx * dt;
  player.x = Math.max(24, Math.min(TRACK_LENGTH - PLAYER_W - 24, player.x));

  const bodyAfterX: Rect = {
    x: player.x,
    y: player.y + 4,
    w: PLAYER_W,
    h: PLAYER_H - 8,
  };

  for (const obs of obstacles) {
    if (obs.type !== 'log') continue;
    const logRect = getStaticObstacleRect(obs);
    if (!rectsOverlap(bodyAfterX, logRect)) continue;

    // Permitir subir si los pies ya estaban casi encima
    if (prevBottom <= logRect.y + 12) continue;

    const hitSpeed = Math.abs(player.vx);
    if (prevX + PLAYER_W <= logRect.x + 8) {
      player.x = logRect.x - PLAYER_W;
      if (hitSpeed > 180 && player.invulnTimer <= 0 && !isDizzy) {
        triggerDizzy(player, -195, -240, 'log', cb);
      } else {
        player.vx = 0;
      }
    } else if (prevX >= logRect.x + logRect.w - 8) {
      player.x = logRect.x + logRect.w;
      if (hitSpeed > 180 && player.invulnTimer <= 0 && !isDizzy) {
        triggerDizzy(player, 195, -240, 'log', cb);
      } else {
        player.vx = 0;
      }
    }
  }

  // Paso vertical
  player.y += player.vy * dt;
  player.grounded = false;

  // ¿El jugador está completamente sobre un hueco?
  const footCenterLeft = player.x + 6;
  const footCenterRight = player.x + PLAYER_W - 6;
  let overPit: Obstacle | null = null;
  for (const obs of obstacles) {
    if (obs.type !== 'pit') continue;
    const pitEnd = obs.x + OBSTACLE_DEFS.pit.width;
    if (footCenterLeft >= obs.x + 6 && footCenterRight <= pitEnd - 6) {
      overPit = obs;
      break;
    }
  }

  // Suelo firme
  if (!overPit && player.y + PLAYER_H >= GROUND_Y && prevBottom <= GROUND_Y + 18) {
    player.y = GROUND_Y - PLAYER_H;
    if (player.vy > 210) {
      player.squashX = 1.2;
      player.squashY = 0.82;
      if (!wasGrounded) cb?.onLand?.();
    }
    player.vy = 0;
    player.grounded = true;
    player.lastSafeX = player.x;
  }

  // Plataformas sólidas (parte superior de troncos)
  for (const obs of obstacles) {
    if (obs.type !== 'log') continue;
    const logRect = getStaticObstacleRect(obs);
    const overlapsX =
      player.x + PLAYER_W > logRect.x + 3 && player.x < logRect.x + logRect.w - 3;
    if (
      overlapsX &&
      player.vy >= 0 &&
      prevBottom <= logRect.y + 14 &&
      player.y + PLAYER_H >= logRect.y
    ) {
      player.y = logRect.y - PLAYER_H;
      if (player.vy > 190 && !wasGrounded) {
        player.squashX = 1.18;
        player.squashY = 0.84;
        cb?.onLand?.();
      }
      player.vy = 0;
      player.grounded = true;
    }
  }

  // Trampolines de hongo
  for (const obs of obstacles) {
    if (obs.type !== 'mushroom') continue;
    const mRect = getStaticObstacleRect(obs);
    const overlapsX =
      player.x + PLAYER_W > mRect.x + 2 && player.x < mRect.x + mRect.w - 2;
    if (
      overlapsX &&
      player.vy >= -40 &&
      prevBottom <= mRect.y + 20 &&
      player.y + PLAYER_H >= mRect.y
    ) {
      player.y = mRect.y - PLAYER_H;
      player.vy = MUSHROOM_VEL;
      player.grounded = false;
      player.dizzyTimer = 0;
      player.squashX = 0.72;
      player.squashY = 1.32;
      cb?.onBounce?.(mRect.x + mRect.w / 2, mRect.y);
      break;
    }
  }

  // Peligros móviles (bola de estambre y rama móvil)
  if (player.invulnTimer <= 0 && player.dizzyTimer <= 0) {
    const hurtBox: Rect = {
      x: player.x + 5,
      y: player.y + 6,
      w: PLAYER_W - 10,
      h: PLAYER_H - 10,
    };

    for (const obs of obstacles) {
      if (obs.type === 'yarn') {
        const yRect = getYarnBallRect(obs, roundTime);
        const cx = yRect.x + yRect.w / 2;
        const cy = yRect.y + yRect.h / 2;
        const radius = yRect.w / 2 - 4;
        if (circleIntersectsRect(cx, cy, radius, hurtBox)) {
          const knockDir =
            player.x + PLAYER_W / 2 >= cx ? 1 : -1;
          triggerDizzy(player, knockDir * 210, -280, 'yarn', cb);
          break;
        }
      } else if (obs.type === 'branch') {
        const bRect = getBranchRect(obs, roundTime);
        const shrinkRect: Rect = {
          x: bRect.x + 4,
          y: bRect.y + 3,
          w: bRect.w - 8,
          h: bRect.h - 6,
        };
        if (rectsOverlap(hurtBox, shrinkRect)) {
          const knockDir =
            player.x + PLAYER_W / 2 >= bRect.x + bRect.w / 2 ? 1 : -1;
          triggerDizzy(player, knockDir * 190, -240, 'branch', cb);
          break;
        }
      }
    }
  }

  // Caída en un hueco: reaparece seguro antes del borde con mareo breve
  if (player.y > WORLD_HEIGHT + 40) {
    const pitX = overPit ? overPit.x : player.lastSafeX + 40;
    const safeX = getSafeRespawnX(pitX, obstacles);
    player.x = safeX;
    player.y = GROUND_Y - PLAYER_H - 20;
    player.respawnFlash = 0.9;
    triggerDizzy(player, 0, -160, 'pit', cb);
  }

  // Polvo ocasional al correr rápido en el suelo
  if (
    player.grounded &&
    Math.abs(player.vx) > 170 &&
    !isDizzy &&
    Math.floor((player.animTime - dt) * 10) !== Math.floor(player.animTime * 10)
  ) {
    if (player.mudSlowed) {
      cb?.onMudSplash?.(player.x + PLAYER_W / 2, GROUND_Y);
    } else {
      cb?.onStepDust?.(player.x + PLAYER_W / 2, GROUND_Y);
    }
  }

  // Meta
  if (player.x + PLAYER_W >= FINISH_X) {
    player.finished = true;
    player.finishTime = roundTime;
    player.animState = 'celebrate';
    cb?.onFinish?.(roundTime);
    return;
  }

  // Estado de animación
  if (player.dizzyTimer > 0) {
    player.animState = 'dizzy';
  } else if (!player.grounded) {
    player.animState = player.vy < 0 ? 'jump' : 'fall';
  } else {
    player.animState = 'run';
  }
}

export function calculateRoundScore(
  finished: boolean,
  finishTime: number | null
): { finishPoints: number; speedPoints: number; totalRoundPoints: number } {
  if (!finished || finishTime === null) {
    return { finishPoints: 0, speedPoints: 0, totalRoundPoints: 0 };
  }
  const finishPoints = 100;
  const clamped = Math.max(0, Math.min(ROUND_TIME_LIMIT, finishTime));
  const speedPoints = Math.max(
    0,
    Math.round(100 * (1 - clamped / ROUND_TIME_LIMIT))
  );
  return {
    finishPoints,
    speedPoints,
    totalRoundPoints: finishPoints + speedPoints,
  };
}

/** Interpolación lineal para jugadores remotos (red a 10 Hz en Fase 2). */
export function interpolateRemotePlayer(
  prev: RemotePlayerSnapshot,
  next: RemotePlayerSnapshot,
  alpha: number
): RemotePlayerSnapshot {
  const t = Math.max(0, Math.min(1, alpha));
  return {
    ...next,
    x: prev.x + (next.x - prev.x) * t,
    y: prev.y + (next.y - prev.y) * t,
    vx: prev.vx + (next.vx - prev.vx) * t,
    vy: prev.vy + (next.vy - prev.vy) * t,
  };
}
