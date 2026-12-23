import {
  BRANCH_BASE_OFFSET_Y,
  BRANCH_SWING_AMP,
  CHARACTERS,
  FINISH_X,
  GROUND_Y,
  OBSTACLE_DEFS,
  PLACEMENT_MAX_X,
  PLACEMENT_MIN_X,
  PLAYER_H,
  PLAYER_W,
  SCENARIOS,
  START_X,
  TRACK_LENGTH,
  VIEWPORT_H,
  VIEWPORT_W,
  YARN_PATROL_RADIUS,
} from './constants';
import { getBranchRect, getStaticObstacleRect, getYarnBallRect } from './track';
import type {
  CharacterId,
  Obstacle,
  ObstacleType,
  PlacementValidation,
  PlayerAnimState,
  PlayerPhysicsState,
  RemotePlayerRenderItem,
  ScenarioId,
} from './types';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  shape: 'circle' | 'rect' | 'star';
}

export interface PlacementPreview {
  type: ObstacleType;
  x: number;
  validation: PlacementValidation;
}

export interface RenderOptions {
  ctx: CanvasRenderingContext2D;
  scenario: ScenarioId;
  cameraX: number;
  roundTime: number;
  ambientTime: number;
  obstacles: Obstacle[];
  player: PlayerPhysicsState;
  character: CharacterId;
  nickname: string;
  particles: Particle[];
  remotePlayers?: RemotePlayerRenderItem[];
  lastPlacedId?: string | null;
  placementMode?: boolean;
  placementPreview?: PlacementPreview | null;
  showFinishWave?: boolean;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points = 5
) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawPawIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string
) {
  ctx.save();
  ctx.fillStyle = color;
  // Almohadilla principal
  ctx.beginPath();
  ctx.ellipse(cx, cy + size * 0.18, size * 0.42, size * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  // Dedos
  const toes = [
    [-0.42, -0.22],
    [-0.16, -0.42],
    [0.16, -0.42],
    [0.42, -0.22],
  ];
  for (const [tx, ty] of toes) {
    ctx.beginPath();
    ctx.ellipse(cx + tx * size, cy + ty * size, size * 0.16, size * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ============================================================
// Fondos paralaje (Bosque, Montaña Nevada, Ciudad de Noche)
// ============================================================

function drawBackground(
  ctx: CanvasRenderingContext2D,
  scenario: ScenarioId,
  cameraX: number,
  t: number
) {
  const def = SCENARIOS[scenario];
  const grad = ctx.createLinearGradient(0, 0, 0, GROUND_Y + 40);
  grad.addColorStop(0, def.skyTop);
  grad.addColorStop(0.58, def.skyMid);
  grad.addColorStop(1, def.skyBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEWPORT_W, VIEWPORT_H);

  if (scenario === 'forest') {
    // Sol y rayos suaves
    const sunX = 760 - cameraX * 0.03;
    const sunY = 92;
    ctx.save();
    const glow = ctx.createRadialGradient(sunX, sunY, 16, sunX, sunY, 150);
    glow.addColorStop(0, 'rgba(255, 248, 198, 0.95)');
    glow.addColorStop(0.35, 'rgba(255, 241, 166, 0.35)');
    glow.addColorStop(1, 'rgba(255, 241, 166, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 150, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFF5B8';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Nubes lentas
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (let i = 0; i < 6; i++) {
      const cx = ((i * 250 - cameraX * 0.08 + t * 8) % (VIEWPORT_W + 260) + (VIEWPORT_W + 260)) % (VIEWPORT_W + 260) - 130;
      const cy = 62 + (i % 3) * 36;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 44, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx - 24, cy + 4, 24, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + 26, cy + 5, 26, 14, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Colinas lejanas
    ctx.fillStyle = '#7EC07B';
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    for (let x = 0; x <= VIEWPORT_W + 40; x += 40) {
      const wx = x + cameraX * 0.16;
      const y = 305 + Math.sin(wx * 0.0042) * 34 + Math.cos(wx * 0.0085) * 16;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(VIEWPORT_W, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    // Colinas medias + pinos
    ctx.fillStyle = '#539A54';
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    for (let x = 0; x <= VIEWPORT_W + 30; x += 30) {
      const wx = x + cameraX * 0.3;
      const y = 342 + Math.sin(wx * 0.0065 + 1.2) * 24;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(VIEWPORT_W, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    const treeSpacing = 120;
    const startIdx = Math.floor((cameraX * 0.45 - 80) / treeSpacing);
    for (let i = startIdx; i < startIdx + 12; i++) {
      const tx = i * treeSpacing - cameraX * 0.45 + (i % 2) * 22;
      const treeH = 92 + ((Math.abs(i * 37) % 4) * 18);
      const baseY = GROUND_Y - 2;
      // Tronco
      ctx.fillStyle = '#6B4226';
      ctx.fillRect(tx - 7, baseY - 30, 14, 34);
      // Copa de pino
      ctx.fillStyle = i % 2 === 0 ? '#2F7D3E' : '#3B8F44';
      ctx.beginPath();
      ctx.moveTo(tx, baseY - treeH - 22);
      ctx.lineTo(tx - 32, baseY - 40);
      ctx.lineTo(tx + 32, baseY - 40);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = i % 2 === 0 ? '#3E9448' : '#4BA651';
      ctx.beginPath();
      ctx.moveTo(tx, baseY - treeH - 4);
      ctx.lineTo(tx - 36, baseY - 22);
      ctx.lineTo(tx + 36, baseY - 22);
      ctx.closePath();
      ctx.fill();
    }
  } else if (scenario === 'snow') {
    // Sol alpino frío
    const sunX = 220 - cameraX * 0.02;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(sunX, 86, 30, 0, Math.PI * 2);
    ctx.fill();

    // Picos nevados lejanos
    const peakSpan = 260;
    const startP = Math.floor((cameraX * 0.14 - 160) / peakSpan);
    for (let i = startP; i < startP + 8; i++) {
      const px = i * peakSpan - cameraX * 0.14;
      const h = 165 + (Math.abs(i * 43) % 4) * 32;
      ctx.fillStyle = i % 2 === 0 ? '#85A7C4' : '#7395B5';
      ctx.beginPath();
      ctx.moveTo(px - 170, GROUND_Y);
      ctx.lineTo(px, GROUND_Y - h);
      ctx.lineTo(px + 170, GROUND_Y);
      ctx.closePath();
      ctx.fill();
      // Gorro de nieve
      ctx.fillStyle = '#F5FAFF';
      ctx.beginPath();
      ctx.moveTo(px, GROUND_Y - h);
      ctx.lineTo(px - 52, GROUND_Y - h + 62);
      ctx.lineTo(px - 18, GROUND_Y - h + 46);
      ctx.lineTo(px + 12, GROUND_Y - h + 66);
      ctx.lineTo(px + 54, GROUND_Y - h + 62);
      ctx.closePath();
      ctx.fill();
    }

    // Lomas medias nevadas
    ctx.fillStyle = '#D6E8F5';
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y);
    for (let x = 0; x <= VIEWPORT_W + 40; x += 40) {
      const wx = x + cameraX * 0.28;
      ctx.lineTo(x, 344 + Math.sin(wx * 0.005) * 20);
    }
    ctx.lineTo(VIEWPORT_W, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    // Abetos escarchados
    const spacing = 135;
    const startT = Math.floor((cameraX * 0.42 - 80) / spacing);
    for (let i = startT; i < startT + 10; i++) {
      const tx = i * spacing - cameraX * 0.42;
      const baseY = GROUND_Y - 2;
      const h = 88 + (Math.abs(i * 19) % 3) * 18;
      ctx.fillStyle = '#564741';
      ctx.fillRect(tx - 6, baseY - 24, 12, 26);
      ctx.fillStyle = '#38626E';
      ctx.beginPath();
      ctx.moveTo(tx, baseY - h);
      ctx.lineTo(tx - 28, baseY - 22);
      ctx.lineTo(tx + 28, baseY - 22);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#F2F8FC';
      ctx.beginPath();
      ctx.moveTo(tx, baseY - h);
      ctx.lineTo(tx - 16, baseY - h + 30);
      ctx.lineTo(tx, baseY - h + 22);
      ctx.lineTo(tx + 16, baseY - h + 30);
      ctx.closePath();
      ctx.fill();
    }

    // Copos de nieve cayendo
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (let i = 0; i < 42; i++) {
      const sx = ((i * 73 - cameraX * 0.25 + t * (16 + (i % 5) * 4) + Math.sin(t + i) * 18) % VIEWPORT_W + VIEWPORT_W) % VIEWPORT_W;
      const sy = ((i * 47 + t * (34 + (i % 4) * 10)) % (GROUND_Y + 20));
      const r = 1.6 + (i % 3) * 0.9;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Ciudad de noche (cielo azul marino con horizonte ámbar cálido)
    // Estrellas
    for (let i = 0; i < 40; i++) {
      const sx = ((i * 97 - cameraX * 0.04) % VIEWPORT_W + VIEWPORT_W) % VIEWPORT_W;
      const sy = 24 + (Math.abs(i * 53) % 190);
      const twinkle = 0.45 + 0.55 * Math.sin(t * 2.2 + i * 1.7);
      ctx.fillStyle = `rgba(255, 244, 214, ${twinkle.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, i % 5 === 0 ? 2.1 : 1.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Luna creciente
    const moonX = 780 - cameraX * 0.025;
    const moonY = 86;
    ctx.fillStyle = '#FFF0BE';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1B2D4B';
    ctx.beginPath();
    ctx.arc(moonX + 10, moonY - 6, 25, 0, Math.PI * 2);
    ctx.fill();

    // Edificios lejanos
    const bSpan = 92;
    const startB = Math.floor((cameraX * 0.22 - 120) / bSpan);
    for (let i = startB; i < startB + 14; i++) {
      const bx = i * bSpan - cameraX * 0.22;
      const bw = 64 + (Math.abs(i * 29) % 3) * 14;
      const bh = 120 + (Math.abs(i * 41) % 5) * 32;
      ctx.fillStyle = '#1C2C42';
      ctx.fillRect(bx, GROUND_Y - bh, bw, bh);
      // Ventanas cálidas
      for (let wy = GROUND_Y - bh + 16; wy < GROUND_Y - 22; wy += 20) {
        for (let wx = bx + 10; wx < bx + bw - 12; wx += 14) {
          if (((Math.abs(i * 7 + wx + wy) * 13) % 5) < 2) {
            ctx.fillStyle = '#F7C96E';
            ctx.fillRect(wx, wy, 7, 10);
          }
        }
      }
    }

    // Edificios cercanos + faroles
    const nearSpan = 165;
    const startN = Math.floor((cameraX * 0.48 - 160) / nearSpan);
    for (let i = startN; i < startN + 9; i++) {
      const bx = i * nearSpan - cameraX * 0.48;
      const bw = 112;
      const bh = 86 + (Math.abs(i * 31) % 4) * 28;
      ctx.fillStyle = '#253549';
      ctx.fillRect(bx, GROUND_Y - bh, bw, bh);
      ctx.fillStyle = '#334861';
      ctx.fillRect(bx, GROUND_Y - bh, bw, 6);
      for (let wy = GROUND_Y - bh + 18; wy < GROUND_Y - 26; wy += 22) {
        for (let wx = bx + 14; wx < bx + bw - 16; wx += 22) {
          if ((Math.abs(i * 11 + wy) % 3) !== 0) {
            ctx.fillStyle = 'rgba(255, 211, 122, 0.85)';
            ctx.fillRect(wx, wy, 10, 12);
          }
        }
      }
      // Farol cálido
      const lampX = bx + bw + 24;
      ctx.fillStyle = '#1B222C';
      ctx.fillRect(lampX - 2, GROUND_Y - 96, 4, 96);
      ctx.fillStyle = '#FFD37A';
      ctx.beginPath();
      ctx.arc(lampX, GROUND_Y - 98, 6, 0, Math.PI * 2);
      ctx.fill();
      const lGlow = ctx.createRadialGradient(lampX, GROUND_Y - 98, 2, lampX, GROUND_Y - 98, 38);
      lGlow.addColorStop(0, 'rgba(255, 211, 122, 0.35)');
      lGlow.addColorStop(1, 'rgba(255, 211, 122, 0)');
      ctx.fillStyle = lGlow;
      ctx.beginPath();
      ctx.arc(lampX, GROUND_Y - 98, 38, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ============================================================
// Suelo con huecos recortados
// ============================================================

function drawGround(
  ctx: CanvasRenderingContext2D,
  scenario: ScenarioId,
  cameraX: number,
  obstacles: Obstacle[]
) {
  const def = SCENARIOS[scenario];
  const pits = obstacles
    .filter((o) => o.type === 'pit')
    .map((o) => ({ start: o.x, end: o.x + OBSTACLE_DEFS.pit.width }))
    .sort((a, b) => a.start - b.start);

  const segments: Array<{ start: number; end: number }> = [];
  let cursor = -100;
  for (const pit of pits) {
    if (pit.start > cursor) segments.push({ start: cursor, end: pit.start });
    cursor = Math.max(cursor, pit.end);
  }
  segments.push({ start: cursor, end: TRACK_LENGTH + 400 });

  for (const seg of segments) {
    const sx = seg.start - cameraX;
    const sw = seg.end - seg.start;
    if (sx + sw < -20 || sx > VIEWPORT_W + 20) continue;

    // Cuerpo subterráneo
    ctx.fillStyle = def.groundBody;
    ctx.fillRect(sx, GROUND_Y + 12, sw, VIEWPORT_H - GROUND_Y);

    // Detalles geométricos sutiles de textura
    ctx.fillStyle = def.groundDetail;
    const firstTile = Math.floor(seg.start / 72) * 72;
    for (let tx = firstTile; tx < seg.end; tx += 72) {
      const lx = tx - cameraX;
      if (lx + 36 < sx || lx > sx + sw) continue;
      const dx = Math.max(lx + 10, sx + 4);
      const dw = Math.min(28, sx + sw - dx);
      if (dw > 6) {
        drawRoundedRect(ctx, dx, GROUND_Y + 38 + ((Math.abs(tx) % 3) * 18), dw, 10, 4);
        ctx.fill();
      }
    }

    // Capa superior
    ctx.fillStyle = def.groundTop;
    ctx.fillRect(sx, GROUND_Y, sw, 16);
    ctx.fillStyle = def.groundEdge;
    ctx.fillRect(sx, GROUND_Y + 14, sw, 6);

    // Rayas de salida/meta o señal de borde cerca de huecos
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(sx, GROUND_Y + 2, sw, 3);
  }

  // Señalización amigable en bordes de huecos
  for (const pit of pits) {
    const leftX = pit.start - cameraX;
    const rightX = pit.end - cameraX;
    if (rightX < -40 || leftX > VIEWPORT_W + 40) continue;

    // Fondo profundo oscuro del hueco
    const pitGrad = ctx.createLinearGradient(0, GROUND_Y, 0, VIEWPORT_H);
    pitGrad.addColorStop(0, 'rgba(20, 18, 22, 0.25)');
    pitGrad.addColorStop(1, 'rgba(14, 12, 18, 0.85)');
    ctx.fillStyle = pitGrad;
    ctx.fillRect(leftX, GROUND_Y, pit.end - pit.start, VIEWPORT_H - GROUND_Y);

    // Estacas rayadas amarillo/naranja
    for (const edgeX of [leftX - 10, rightX + 2]) {
      ctx.fillStyle = '#F2C14E';
      drawRoundedRect(ctx, edgeX, GROUND_Y - 18, 8, 20, 2);
      ctx.fill();
      ctx.fillStyle = '#D95D39';
      ctx.fillRect(edgeX, GROUND_Y - 12, 8, 5);
    }
  }
}

// ============================================================
// Arco de Salida y Bandera de "The Republic of Furrys"
// ============================================================

function drawStartArch(ctx: CanvasRenderingContext2D, cameraX: number) {
  const x = START_X - cameraX;
  if (x < -140 || x > VIEWPORT_W + 140) return;

  ctx.save();
  // Poste
  ctx.fillStyle = '#6A472F';
  ctx.fillRect(x - 16, GROUND_Y - 135, 10, 135);
  ctx.fillRect(x + 36, GROUND_Y - 135, 10, 135);

  // Cartel
  ctx.fillStyle = '#FFF6E3';
  ctx.strokeStyle = '#6A472F';
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, x - 34, GROUND_Y - 160, 98, 36, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#3B281B';
  ctx.font = '800 15px Fredoka, Nunito, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SALIDA', x + 15, GROUND_Y - 142);

  // Línea en el suelo
  ctx.fillStyle = '#FFF6E3';
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#2D2420';
    ctx.fillRect(x + 12 + i * 8, GROUND_Y, 8, 12);
  }
  ctx.restore();
}

function drawFinishFlag(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  t: number
) {
  const x = FINISH_X - cameraX;
  if (x < -220 || x > VIEWPORT_W + 240) return;

  ctx.save();
  // Línea a cuadros en el suelo
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 5; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#FFFFFF' : '#222026';
      ctx.fillRect(x - 6 + col * 9, GROUND_Y + row * 7, 9, 7);
    }
  }

  // Mástil dorado
  const poleTop = GROUND_Y - 220;
  ctx.fillStyle = '#5D4037';
  ctx.fillRect(x - 5, poleTop, 10, 220);
  ctx.fillStyle = '#F2B84B';
  ctx.fillRect(x - 2, poleTop, 4, 220);
  ctx.beginPath();
  ctx.arc(x, poleTop - 4, 9, 0, Math.PI * 2);
  ctx.fill();

  // Bandera ondeando de "The Republic of Furrys"
  const flagW = 148;
  const flagH = 88;
  const fx = x + 5;
  const fy = poleTop + 8;

  // Forma ondeada en tres franjas (verde bosque, crema, coral cálido)
  const stripeColors = ['#2E7D5B', '#FFF5E0', '#E06A3B'];
  for (let s = 0; s < 3; s++) {
    const sy0 = fy + (s * flagH) / 3;
    const sy1 = fy + ((s + 1) * flagH) / 3;
    ctx.fillStyle = stripeColors[s];
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const p = i / 16;
      const px = fx + p * flagW;
      const wave = Math.sin(t * 4.8 - p * 4.2) * (p * 7);
      if (i === 0) ctx.moveTo(px, sy0 + wave);
      else ctx.lineTo(px, sy0 + wave);
    }
    for (let i = 16; i >= 0; i--) {
      const p = i / 16;
      const px = fx + p * flagW;
      const wave = Math.sin(t * 4.8 - p * 4.2) * (p * 7);
      ctx.lineTo(px, sy1 + wave);
    }
    ctx.closePath();
    ctx.fill();
  }

  // Borde suave de la bandera
  ctx.strokeStyle = 'rgba(40, 30, 20, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= 16; i++) {
    const p = i / 16;
    const wave = Math.sin(t * 4.8 - p * 4.2) * (p * 7);
    if (i === 0) ctx.moveTo(fx + p * flagW, fy + wave);
    else ctx.lineTo(fx + p * flagW, fy + wave);
  }
  for (let i = 16; i >= 0; i--) {
    const p = i / 16;
    const wave = Math.sin(t * 4.8 - p * 4.2) * (p * 7);
    ctx.lineTo(fx + p * flagW, fy + flagH + wave);
  }
  ctx.closePath();
  ctx.stroke();

  // Emblema central: huella + estrellas
  const midWave = Math.sin(t * 4.8 - 0.5 * 4.2) * 3.5;
  drawPawIcon(ctx, fx + flagW * 0.5, fy + flagH * 0.5 + midWave, 14, '#2D2420');
  ctx.fillStyle = '#F2B84B';
  drawStar(ctx, fx + flagW * 0.24, fy + flagH * 0.5 + midWave * 0.5, 6.5, 3, 5);
  ctx.fill();
  drawStar(ctx, fx + flagW * 0.76, fy + flagH * 0.5 + midWave * 1.4, 6.5, 3, 5);
  ctx.fill();

  // Cartel inferior con el nombre oficial de la meta
  ctx.fillStyle = '#24352F';
  ctx.strokeStyle = '#F2B84B';
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, x - 92, poleTop - 44, 198, 32, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFF7E6';
  ctx.font = '800 13px Fredoka, Nunito, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('The Republic of Furrys', x + 7, poleTop - 28);

  ctx.restore();
}

// ============================================================
// Obstáculos originales
// ============================================================

export function drawObstacle(
  ctx: CanvasRenderingContext2D,
  obs: Obstacle,
  cameraX: number,
  roundTime: number,
  highlight = false,
  alpha = 1
) {
  ctx.save();
  ctx.globalAlpha = alpha;

  if (obs.type === 'log') {
    const r = getStaticObstacleRect(obs);
    const x = r.x - cameraX;
    if (x + r.w < -30 || x > VIEWPORT_W + 30) {
      ctx.restore();
      return;
    }
    // Sombra
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(x + r.w / 2, GROUND_Y + 2, r.w * 0.52, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cuerpo del tronco
    ctx.fillStyle = '#7A4A28';
    drawRoundedRect(ctx, x, r.y, r.w, r.h, 14);
    ctx.fill();
    ctx.strokeStyle = '#4B2B15';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Líneas de corteza
    ctx.strokeStyle = '#5B351B';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 28, r.y + 12);
    ctx.lineTo(x + r.w - 10, r.y + 12);
    ctx.moveTo(x + 24, r.y + 26);
    ctx.lineTo(x + r.w - 12, r.y + 26);
    ctx.moveTo(x + 30, r.y + 38);
    ctx.lineTo(x + r.w - 16, r.y + 38);
    ctx.stroke();

    // Cara frontal con anillos de madera
    ctx.fillStyle = '#C9986B';
    ctx.beginPath();
    ctx.ellipse(x + 14, r.y + r.h / 2, 12, r.h / 2 - 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4B2B15';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.strokeStyle = '#9C6C42';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(x + 14, r.y + r.h / 2, 7, r.h * 0.28, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Musgo encima
    ctx.fillStyle = '#6AB04C';
    ctx.beginPath();
    ctx.ellipse(x + 42, r.y + 4, 18, 6, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 56, r.y + 5, 10, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (obs.type === 'mud') {
    const r = getStaticObstacleRect(obs);
    const x = r.x - cameraX;
    if (x + r.w < -30 || x > VIEWPORT_W + 30) {
      ctx.restore();
      return;
    }
    ctx.fillStyle = '#5C3B24';
    ctx.beginPath();
    ctx.ellipse(x + r.w / 2, GROUND_Y + 3, r.w / 2, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#734B2E';
    ctx.beginPath();
    ctx.ellipse(x + r.w / 2, GROUND_Y + 1, r.w * 0.44, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    // Burbujas suaves
    for (let i = 0; i < 3; i++) {
      const bx = x + 28 + i * 44;
      const pulse = 3 + Math.abs(Math.sin(roundTime * 2.5 + i * 1.9 + obs.seedOffset)) * 3;
      ctx.fillStyle = '#8A5D3B';
      ctx.beginPath();
      ctx.arc(bx, GROUND_Y - 1, pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(bx - 1.5, GROUND_Y - 2.5, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (obs.type === 'yarn') {
    // Rango de patrulla punteado sutil
    const patrolStart = obs.x - cameraX;
    const patrolW = OBSTACLE_DEFS.yarn.footprintWidth;
    if (patrolStart + patrolW < -30 || patrolStart > VIEWPORT_W + 30) {
      ctx.restore();
      return;
    }

    ctx.strokeStyle = 'rgba(186, 62, 102, 0.28)';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(patrolStart + 18, GROUND_Y - 3);
    ctx.lineTo(patrolStart + patrolW - 18, GROUND_Y - 3);
    ctx.stroke();
    ctx.setLineDash([]);

    const r = getYarnBallRect(obs, roundTime);
    const cx = r.x + r.w / 2 - cameraX;
    const cy = r.y + r.h / 2;
    const radius = r.w / 2;
    const spin =
      Math.cos(roundTime * 1.65 + obs.seedOffset) * (YARN_PATROL_RADIUS / radius);

    // Hilo suelto que la sigue
    ctx.strokeStyle = '#C94C74';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - radius * 0.6, GROUND_Y - 2);
    ctx.quadraticCurveTo(cx - radius * 1.3, GROUND_Y - 12, cx - radius * 1.8, GROUND_Y - 2);
    ctx.stroke();

    // Sombra
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(cx, GROUND_Y + 2, radius * 0.85, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bola giratoria
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(spin);
    ctx.fillStyle = '#E05780';
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8F2948';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Líneas de estambre
    ctx.strokeStyle = '#F7A8BE';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.72, -0.7, 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.72, 2.2, 4.4);
    ctx.stroke();
    ctx.strokeStyle = '#B8365D';
    ctx.beginPath();
    ctx.moveTo(-radius * 0.8, -4);
    ctx.quadraticCurveTo(0, -14, radius * 0.8, 5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-radius * 0.7, 10);
    ctx.quadraticCurveTo(4, -2, radius * 0.6, -12);
    ctx.stroke();
    ctx.restore();
  } else if (obs.type === 'branch') {
    const r = getBranchRect(obs, roundTime);
    const x = r.x - cameraX;
    if (x + r.w < -40 || x > VIEWPORT_W + 40) {
      ctx.restore();
      return;
    }

    // Liana/cuerda superior que sostiene la rama móvil
    const midX = x + r.w / 2;
    const minAnchorY = GROUND_Y - BRANCH_BASE_OFFSET_Y - BRANCH_SWING_AMP - 70;
    ctx.strokeStyle = '#536D3E';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(midX - 24, Math.max(0, minAnchorY));
    ctx.lineTo(midX - 24, r.y + 4);
    ctx.moveTo(midX + 24, Math.max(0, minAnchorY));
    ctx.lineTo(midX + 24, r.y + 4);
    ctx.stroke();

    // Cuerpo de la rama
    ctx.fillStyle = '#734B2E';
    drawRoundedRect(ctx, x, r.y, r.w, r.h, 11);
    ctx.fill();
    ctx.strokeStyle = '#422916';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Hojas simpáticas a los lados
    ctx.fillStyle = '#62B04B';
    ctx.beginPath();
    ctx.ellipse(x + 12, r.y + 1, 13, 7, -0.35, 0, Math.PI * 2);
    ctx.ellipse(x + r.w - 14, r.y + 2, 13, 7, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#85D064';
    ctx.beginPath();
    ctx.ellipse(x + 28, r.y + 1, 8, 4.5, -0.15, 0, Math.PI * 2);
    ctx.fill();
  } else if (obs.type === 'mushroom') {
    const r = getStaticObstacleRect(obs);
    const x = r.x - cameraX;
    if (x + r.w < -30 || x > VIEWPORT_W + 30) {
      ctx.restore();
      return;
    }
    const pulse = Math.sin(roundTime * 4 + obs.seedOffset) * 2;
    // Tallo
    ctx.fillStyle = '#F7E7CE';
    ctx.strokeStyle = '#8E6B4F';
    ctx.lineWidth = 2.5;
    drawRoundedRect(ctx, x + 22, r.y + 18, 24, r.h - 16, 6);
    ctx.fill();
    ctx.stroke();

    // Sombrero saltarín rojo coral con puntos crema
    ctx.fillStyle = '#E4573D';
    ctx.strokeStyle = '#7E281B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(x + r.w / 2, r.y + 18 - pulse * 0.5, r.w / 2, 19 + pulse * 0.4, 0, Math.PI, 0, false);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Base del sombrero
    ctx.fillStyle = '#F2C9B6';
    ctx.fillRect(x + 4, r.y + 17 - pulse * 0.5, r.w - 8, 5);

    // Puntos blancos
    ctx.fillStyle = '#FFF7E8';
    ctx.beginPath();
    ctx.arc(x + 20, r.y + 10 - pulse * 0.5, 5.5, 0, Math.PI * 2);
    ctx.arc(x + 38, r.y + 6 - pulse * 0.5, 6.2, 0, Math.PI * 2);
    ctx.arc(x + 52, r.y + 13 - pulse * 0.5, 4.2, 0, Math.PI * 2);
    ctx.fill();

    // Flechita discreta de rebote
    ctx.strokeStyle = '#FFF3C4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + r.w / 2 - 6, r.y - 8 - pulse);
    ctx.lineTo(x + r.w / 2, r.y - 14 - pulse);
    ctx.lineTo(x + r.w / 2 + 6, r.y - 8 - pulse);
    ctx.stroke();
  }

  // Etiqueta si es el último obstáculo colocado por el jugador
  if (highlight) {
    const def = OBSTACLE_DEFS[obs.type];
    const cx = obs.x + def.footprintWidth / 2 - cameraX;
    const badgeY = obs.type === 'pit' ? GROUND_Y - 40 : GROUND_Y - def.height - 28;
    ctx.fillStyle = '#2B5E42';
    drawRoundedRect(ctx, cx - 34, badgeY - 12, 68, 22, 8);
    ctx.fill();
    ctx.fillStyle = '#FFF7E6';
    ctx.font = '700 11px Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NUEVO', cx, badgeY - 1);
  }

  ctx.restore();
}

// ============================================================
// 6 Personajes Furry Originales + 5 Animaciones
// ============================================================

export function drawFurryCharacter(
  ctx: CanvasRenderingContext2D,
  character: CharacterId,
  x: number,
  y: number,
  animState: PlayerAnimState,
  animTime: number,
  facing: 1 | -1 = 1,
  squashX = 1,
  squashY = 1,
  scale = 1
) {
  const pal = CHARACTERS[character];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing * scale * squashX, scale * squashY);

  // Ciclos de animación
  const runCycle = animTime * 13;
  const isRunning = animState === 'run';
  const isJumping = animState === 'jump';
  const isFalling = animState === 'fall';
  const isCelebrating = animState === 'celebrate';
  const isDizzy = animState === 'dizzy';

  const bob = isRunning
    ? Math.abs(Math.sin(runCycle)) * -4.5
    : isCelebrating
      ? Math.abs(Math.sin(animTime * 8.5)) * -12
      : 0;
  const bodyTilt = isRunning
    ? 0.08
    : isJumping
      ? -0.1
      : isFalling
        ? 0.1
        : isDizzy
          ? Math.sin(animTime * 12) * 0.14
          : Math.sin(animTime * 5) * 0.06;

  ctx.translate(0, bob);
  ctx.rotate(bodyTilt);

  // Cola / plumas traseras
  const tailWag = Math.sin(animTime * (isCelebrating ? 14 : 8)) * 0.25;
  ctx.save();
  ctx.translate(-9, -15);
  ctx.rotate(tailWag - 0.3);
  if (character === 'fox') {
    ctx.fillStyle = pal.primary;
    ctx.beginPath();
    ctx.ellipse(-10, -2, 13, 7, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.belly;
    ctx.beginPath();
    ctx.ellipse(-18, -5, 6, 4.5, -0.35, 0, Math.PI * 2);
    ctx.fill();
  } else if (character === 'wolf') {
    ctx.fillStyle = pal.primary;
    ctx.beginPath();
    ctx.ellipse(-10, -2, 12, 6, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.belly;
    ctx.beginPath();
    ctx.ellipse(-17, -3, 5, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (character === 'cat') {
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-14, -4, -12, -16);
    ctx.stroke();
  } else if (character === 'raccoon') {
    ctx.fillStyle = pal.primary;
    ctx.beginPath();
    ctx.ellipse(-11, -1, 13, 6.5, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.accent;
    ctx.fillRect(-10, -7, 4, 12);
    ctx.fillRect(-18, -6, 4, 11);
  } else if (character === 'rabbit') {
    ctx.fillStyle = pal.belly;
    ctx.beginPath();
    ctx.arc(-8, 1, 6.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Búho: cola de plumas
    ctx.fillStyle = pal.secondary;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-12, -4);
    ctx.lineTo(-10, 6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Piernas
  const legA = isRunning ? Math.sin(runCycle) * 7 : isJumping ? -5 : isFalling ? 6 : 0;
  const legB = isRunning ? -Math.sin(runCycle) * 7 : isJumping ? 4 : isFalling ? -5 : 0;
  ctx.fillStyle = pal.secondary;
  drawRoundedRect(ctx, -9 + legA * 0.4, -12, 8, 12 + (isJumping ? -2 : 0), 4);
  ctx.fill();
  ctx.fillStyle = pal.primary;
  drawRoundedRect(ctx, 1 + legB * 0.4, -12, 8, 12 + (isJumping ? -2 : 0), 4);
  ctx.fill();

  // Torso
  ctx.fillStyle = pal.primary;
  ctx.strokeStyle = '#2B211C';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, -12, -29, 24, 21, 10);
  ctx.fill();
  ctx.stroke();

  // Pancita
  ctx.fillStyle = pal.belly;
  ctx.beginPath();
  ctx.ellipse(2, -18, 7, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Brazos / alas
  ctx.save();
  if (isCelebrating) {
    // Brazos arriba celebrando
    ctx.fillStyle = pal.secondary;
    ctx.save();
    ctx.translate(-10, -24);
    ctx.rotate(-2.3);
    drawRoundedRect(ctx, -3, 0, 7, 13, 3.5);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(10, -24);
    ctx.rotate(2.3);
    drawRoundedRect(ctx, -3, 0, 7, 13, 3.5);
    ctx.fill();
    ctx.restore();
  } else if (character === 'owl') {
    const flap = isJumping || isFalling ? Math.sin(animTime * 18) * 0.7 - 0.5 : Math.sin(runCycle) * 0.25;
    ctx.translate(-2, -24);
    ctx.rotate(flap);
    ctx.fillStyle = pal.secondary;
    ctx.beginPath();
    ctx.ellipse(-4, 6, 6.5, 11, 0.25, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const armSwing = isRunning ? -Math.sin(runCycle) * 0.6 : isFalling ? -0.9 : 0.2;
    ctx.translate(0, -23);
    ctx.rotate(armSwing);
    ctx.fillStyle = pal.secondary;
    drawRoundedRect(ctx, -4, 0, 7, 11, 3.5);
    ctx.fill();
  }
  ctx.restore();

  // Cabeza
  ctx.save();
  ctx.translate(1, -36);

  // Orejas específicas de cada especie
  if (character === 'rabbit') {
    const earLag = isJumping ? -0.25 : isFalling ? 0.2 : Math.sin(runCycle) * 0.08;
    for (const [ex, rot] of [[-6, -0.18 + earLag], [5, 0.14 + earLag]] as const) {
      ctx.save();
      ctx.translate(ex, -8);
      ctx.rotate(rot);
      ctx.fillStyle = pal.primary;
      ctx.strokeStyle = '#2B211C';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, -10, 4.8, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.earInner;
      ctx.beginPath();
      ctx.ellipse(0, -10, 2.4, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (character === 'owl') {
    // Penachos
    ctx.fillStyle = pal.secondary;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * 4, -9);
      ctx.lineTo(dir * 12, -17);
      ctx.lineTo(dir * 12, -6);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    // Orejas triangulares o redondeadas
    const round = character === 'raccoon';
    for (const ex of [-8, 5]) {
      ctx.fillStyle = character === 'fox' || character === 'cat' ? pal.primary : pal.secondary;
      ctx.strokeStyle = '#2B211C';
      ctx.lineWidth = 2;
      if (round) {
        ctx.beginPath();
        ctx.arc(ex + 2, -9, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = pal.earInner;
        ctx.beginPath();
        ctx.arc(ex + 2, -9, 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(ex - 4, -4);
        ctx.lineTo(ex + 1, -17);
        ctx.lineTo(ex + 8, -4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = pal.earInner;
        ctx.beginPath();
        ctx.moveTo(ex - 1, -6);
        ctx.lineTo(ex + 1.5, -12.5);
        ctx.lineTo(ex + 5, -6);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // Cráneo principal
  ctx.fillStyle = pal.primary;
  ctx.strokeStyle = '#2B211C';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 0, 14, 12.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Marcas faciales
  if (character === 'raccoon') {
    ctx.fillStyle = pal.accent;
    drawRoundedRect(ctx, -10, -4, 21, 8, 4);
    ctx.fill();
  } else if (character === 'fox' || character === 'wolf' || character === 'cat') {
    ctx.fillStyle = pal.belly;
    ctx.beginPath();
    ctx.ellipse(5, 4, 8, 6, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (character === 'owl') {
    ctx.fillStyle = pal.belly;
    ctx.beginPath();
    ctx.ellipse(3, 1, 9, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ojos según estado de animación
  if (isDizzy) {
    ctx.strokeStyle = '#2B211C';
    ctx.lineWidth = 2;
    for (const ex of [-2, 6]) {
      ctx.beginPath();
      ctx.arc(ex, -1, 3.2, 0, Math.PI * 1.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ex, -1, 1.4, Math.PI, Math.PI * 2.4);
      ctx.stroke();
    }
  } else if (isCelebrating) {
    ctx.strokeStyle = '#2B211C';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (const ex of [-2, 6]) {
      ctx.beginPath();
      ctx.arc(ex, 0, 3.2, Math.PI, 0);
      ctx.stroke();
    }
  } else {
    for (const ex of [-1, 7]) {
      ctx.fillStyle = pal.eye;
      ctx.beginPath();
      ctx.ellipse(ex, -1, character === 'owl' ? 3.2 : 2.6, 3.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ex + 0.8, -2.2, 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Hocico / pico
  if (character === 'owl') {
    ctx.fillStyle = pal.nose;
    ctx.beginPath();
    ctx.moveTo(4, 1);
    ctx.lineTo(12, 3.5);
    ctx.lineTo(4, 6);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = pal.nose;
    ctx.beginPath();
    ctx.ellipse(11, 2.5, 3.4, 2.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Estrellas giratorias si está mareado (cero sangre / violencia)
  if (isDizzy) {
    for (let i = 0; i < 3; i++) {
      const ang = animTime * 7 + (i * Math.PI * 2) / 3;
      const sx = Math.cos(ang) * 16;
      const sy = -18 + Math.sin(ang) * 5;
      ctx.fillStyle = i % 2 === 0 ? '#FFD447' : '#FFF4B8';
      ctx.strokeStyle = '#9C6B16';
      ctx.lineWidth = 1.2;
      drawStar(ctx, sx, sy, 5.5, 2.4, 5);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();
  ctx.restore();
}

// ============================================================
// Superposición del modo de colocación entre rondas
// ============================================================

function drawPlacementGuides(
  ctx: CanvasRenderingContext2D,
  cameraX: number,
  preview: PlacementPreview | null | undefined,
  roundTime: number
) {
  ctx.save();
  // Zonas seguras
  const startZoneRight = PLACEMENT_MIN_X - cameraX;
  if (startZoneRight > 0) {
    ctx.fillStyle = 'rgba(235, 92, 68, 0.14)';
    ctx.fillRect(0, 0, startZoneRight, VIEWPORT_H);
    ctx.strokeStyle = 'rgba(235, 92, 68, 0.65)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(startZoneRight, 0);
    ctx.lineTo(startZoneRight, VIEWPORT_H);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#B83823';
    ctx.font = '800 13px Fredoka, Nunito, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('Zona segura (salida)', Math.max(130, startZoneRight - 10), 66);
  }

  const endZoneLeft = PLACEMENT_MAX_X - cameraX;
  if (endZoneLeft < VIEWPORT_W) {
    ctx.fillStyle = 'rgba(235, 92, 68, 0.14)';
    ctx.fillRect(Math.max(0, endZoneLeft), 0, VIEWPORT_W - endZoneLeft, VIEWPORT_H);
    ctx.strokeStyle = 'rgba(235, 92, 68, 0.65)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(endZoneLeft, 0);
    ctx.lineTo(endZoneLeft, VIEWPORT_H);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#B83823';
    ctx.font = '800 13px Fredoka, Nunito, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Zona segura (meta)', Math.min(VIEWPORT_W - 140, endZoneLeft + 10), 66);
  }

  if (preview) {
    const def = OBSTACLE_DEFS[preview.type];
    const valid = preview.validation.valid;
    const fx = preview.x - cameraX;
    const fw = def.footprintWidth;

    // Caja de ocupación
    ctx.fillStyle = valid ? 'rgba(46, 168, 92, 0.18)' : 'rgba(220, 62, 54, 0.22)';
    ctx.strokeStyle = valid ? '#289452' : '#C9342C';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 5]);
    drawRoundedRect(ctx, fx, GROUND_Y - 120, fw, 145, 10);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // Vista previa del obstáculo
    if (preview.type === 'pit') {
      ctx.fillStyle = valid ? 'rgba(40, 148, 82, 0.45)' : 'rgba(201, 52, 44, 0.45)';
      ctx.fillRect(fx, GROUND_Y, def.width, 90);
    } else {
      drawObstacle(
        ctx,
        {
          id: '__preview__',
          type: preview.type,
          x: preview.x,
          roundPlaced: 0,
          seedOffset: 0,
        },
        cameraX,
        roundTime,
        false,
        0.8
      );
    }

    // Globo de estado
    const msg = valid
      ? `✓ Aquí puedes poner ${def.name}`
      : `✕ ${preview.validation.reason ?? 'No se puede colocar aquí'}`;
    ctx.font = '700 13px Nunito, sans-serif';
    const textW = Math.max(120, ctx.measureText(msg).width + 24);
    const pillX = Math.max(12, Math.min(VIEWPORT_W - textW - 12, fx + fw / 2 - textW / 2));
    const pillY = GROUND_Y - 158;
    ctx.fillStyle = valid ? '#1E6B40' : '#A92A22';
    drawRoundedRect(ctx, pillX, pillY, textW, 28, 14);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(msg, pillX + textW / 2, pillY + 14);
  }

  ctx.restore();
}

function drawParticles(
  ctx: CanvasRenderingContext2D,
  particles: Particle[],
  cameraX: number
) {
  for (const p of particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    const px = p.x - cameraX;
    if (p.shape === 'rect') {
      ctx.translate(px, p.y);
      ctx.rotate(p.life * 8);
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
    } else if (p.shape === 'star') {
      drawStar(ctx, px, p.y, p.size, p.size * 0.45, 5);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(px, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export function renderGameScene(opts: RenderOptions): void {
  const {
    ctx,
    scenario,
    cameraX,
    roundTime,
    ambientTime,
    obstacles,
    player,
    character,
    nickname,
    particles,
    remotePlayers,
    lastPlacedId,
    placementMode,
    placementPreview,
  } = opts;

  ctx.clearRect(0, 0, VIEWPORT_W, VIEWPORT_H);

  // 1. Fondo paralaje
  drawBackground(ctx, scenario, cameraX, ambientTime);

  // 2. Suelo con huecos
  drawGround(ctx, scenario, cameraX, obstacles);

  // 3. Salida y bandera de The Republic of Furrys
  drawStartArch(ctx, cameraX);
  drawFinishFlag(ctx, cameraX, ambientTime);

  // 4. Obstáculos
  for (const obs of obstacles) {
    if (obs.type === 'pit') continue;
    drawObstacle(
      ctx,
      obs,
      cameraX,
      roundTime,
      Boolean(lastPlacedId && obs.id === lastPlacedId)
    );
  }

  // 4b. Jugadores remotos (multijugador, sin choques entre jugadores)
  if (!placementMode && remotePlayers && remotePlayers.length > 0) {
    for (const rp of remotePlayers) {
      const rFootX = rp.x + PLAYER_W / 2 - cameraX;
      const rFootY = rp.y + PLAYER_H;
      if (rFootX < -80 || rFootX > VIEWPORT_W + 80) continue;

      if (rFootY <= GROUND_Y + 6) {
        const dist = Math.max(0, GROUND_Y - rFootY);
        const sScale = Math.max(0.35, 1 - dist / 240);
        ctx.fillStyle = `rgba(0,0,0,${(0.14 * sScale).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(rFootX, GROUND_Y + 2, 15 * sScale, 4 * sScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.globalAlpha = 0.84;
      drawFurryCharacter(
        ctx,
        rp.character,
        rFootX,
        rFootY,
        rp.animState,
        rp.animTime,
        rp.facing,
        1,
        1
      );
      ctx.restore();

      const label = rp.finished ? `✓ ${rp.nickname}` : rp.nickname;
      const rNameY = Math.max(20, rFootY - 68);
      ctx.save();
      ctx.font = '700 11px Nunito, sans-serif';
      const rw = Math.max(42, ctx.measureText(label).width + 12);
      ctx.fillStyle = rp.finished ? 'rgba(43, 122, 84, 0.86)' : 'rgba(56, 78, 98, 0.72)';
      drawRoundedRect(ctx, rFootX - rw / 2, rNameY - 9, rw, 18, 9);
      ctx.fill();
      ctx.fillStyle = '#FFF9EE';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, rFootX, rNameY);
      ctx.restore();
    }
  }

  // 5. Personaje local (oculto solo en parpadeo suave tras reaparecer)
  if (!placementMode) {
    const blink =
      player.invulnTimer > 0 && Math.floor(ambientTime * 16) % 2 === 0;
    const footX = player.x + PLAYER_W / 2 - cameraX;
    const footY = player.y + PLAYER_H;

    // Sombra bajo el personaje si está cerca del suelo
    if (footY <= GROUND_Y + 6) {
      const dist = Math.max(0, GROUND_Y - footY);
      const sScale = Math.max(0.35, 1 - dist / 240);
      ctx.fillStyle = `rgba(0,0,0,${(0.22 * sScale).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(footX, GROUND_Y + 2, 16 * sScale, 4.5 * sScale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    if (blink) ctx.globalAlpha = 0.65;
    drawFurryCharacter(
      ctx,
      character,
      footX,
      footY,
      player.animState,
      player.animTime,
      player.facing,
      player.squashX,
      player.squashY
    );
    ctx.restore();

    // Etiqueta de apodo discreta sobre el personaje
    const nameY = Math.max(20, footY - 68);
    ctx.save();
    ctx.font = '700 12px Nunito, sans-serif';
    const w = Math.max(46, ctx.measureText(nickname).width + 14);
    ctx.fillStyle = 'rgba(30, 26, 22, 0.72)';
    drawRoundedRect(ctx, footX - w / 2, nameY - 10, w, 20, 10);
    ctx.fill();
    ctx.fillStyle = '#FFF9EE';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(nickname, footX, nameY);
    ctx.restore();
  }

  // 6. Partículas
  drawParticles(ctx, particles, cameraX);

  // 7. Guías de colocación si estamos entre rondas
  if (placementMode) {
    drawPlacementGuides(ctx, cameraX, placementPreview, ambientTime);
  }
}
