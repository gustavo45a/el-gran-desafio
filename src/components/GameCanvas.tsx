'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '@/game/audio';
import {
  FIXED_DT,
  GROUND_Y,
  OBSTACLE_DEFS,
  PLACEMENT_MAX_X,
  PLACEMENT_MIN_X,
  PLAYER_W,
  ROUND_TIME_LIMIT,
  START_X,
  TRACK_LENGTH,
  VIEWPORT_H,
  VIEWPORT_W,
} from '@/game/constants';
import {
  createInitialPlayer,
  interpolateRemotePlayer,
  stepPlayerPhysics,
} from '@/game/physics';
import {
  renderGameScene,
  type Particle,
  type PlacementPreview,
} from '@/game/renderer';
import { centerToObstacleX, validateObstaclePlacement } from '@/game/track';
import type {
  CharacterId,
  GamePhase,
  Obstacle,
  ObstacleType,
  PlacementValidation,
  PlayerAnimState,
  PlayerPhysicsState,
  RemotePlayerRenderItem,
  RemotePlayerSnapshot,
  ScenarioId,
} from '@/game/types';

export interface LocalPositionPayload {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  animState: PlayerAnimState;
}

interface GameCanvasProps {
  phase: GamePhase;
  roundKey: number;
  scenario: ScenarioId;
  character: CharacterId;
  nickname: string;
  obstacles: Obstacle[];
  lastPlacedId: string | null;
  selectedObstacleType: ObstacleType;
  showTouchControls: boolean;
  remoteSnapshots?: RemotePlayerSnapshot[];
  remoteMeta?: Record<string, { nickname: string; character: CharacterId }>;
  localPlayerId?: string | null;
  onSendPosition?: (snap: LocalPositionPayload) => void;
  onToggleMute: () => void;
  onHudUpdate: (timeElapsed: number, progress: number, dizzy: boolean, mud: boolean) => void;
  onRoundFinish: (finishTime: number) => void;
  onRoundTimeout: () => void;
  onPlaceSelect: (x: number, validation: PlacementValidation) => void;
}

const MAX_CAMERA_X = TRACK_LENGTH - VIEWPORT_W;

export function GameCanvas({
  phase,
  roundKey,
  scenario,
  character,
  nickname,
  obstacles,
  lastPlacedId,
  selectedObstacleType,
  showTouchControls,
  remoteSnapshots,
  remoteMeta,
  localPlayerId,
  onSendPosition,
  onToggleMute,
  onHudUpdate,
  onRoundFinish,
  onRoundTimeout,
  onPlaceSelect,
}: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerRef = useRef<PlayerPhysicsState>(createInitialPlayer(START_X));
  const obstaclesRef = useRef<Obstacle[]>(obstacles);
  const particlesRef = useRef<Particle[]>([]);
  const cameraXRef = useRef(0);
  const roundTimeRef = useRef(0);
  const ambientTimeRef = useRef(0);
  const finishedReportedRef = useRef(false);
  const timeoutReportedRef = useRef(false);
  const lastHudPushRef = useRef(0);
  const lastPosSendRef = useRef(0);

  // Interpolación suave de jugadores remotos (~10 Hz -> 60 FPS)
  const remoteBufferRef = useRef<
    Map<
      string,
      { prev: RemotePlayerSnapshot; next: RemotePlayerSnapshot; receivedAt: number; animTime: number }
    >
  >(new Map());

  // Entradas combinadas de teclado y controles táctiles
  const keysRef = useRef({
    left: false,
    right: false,
    jumpHeld: false,
    jumpPressedQueue: false,
  });
  const touchRef = useRef({
    left: false,
    right: false,
    jumpHeld: false,
    jumpPressedQueue: false,
  });

  // Estado del modo colocación
  const [placeCamera, setPlaceCamera] = useState(320);
  const placeCameraRef = useRef(320);
  const previewXRef = useRef<number>(760);
  const draggingRef = useRef<{ active: boolean; startClientX: number; startCam: number; moved: boolean }>({
    active: false,
    startClientX: 0,
    startCam: 0,
    moved: false,
  });

  // Mantener refs sincronizadas sin reiniciar el bucle
  const phaseRef = useRef(phase);
  const scenarioRef = useRef(scenario);
  const characterRef = useRef(character);
  const nicknameRef = useRef(nickname);
  const lastPlacedIdRef = useRef(lastPlacedId);
  const selectedTypeRef = useRef(selectedObstacleType);
  const remoteMetaRef = useRef(remoteMeta);
  const localPlayerIdRef = useRef(localPlayerId);
  const onSendPositionRef = useRef(onSendPosition);
  const onRoundFinishRef = useRef(onRoundFinish);
  const onRoundTimeoutRef = useRef(onRoundTimeout);
  const onHudUpdateRef = useRef(onHudUpdate);
  const onToggleMuteRef = useRef(onToggleMute);
  const onPlaceSelectRef = useRef(onPlaceSelect);

  useEffect(() => {
    remoteMetaRef.current = remoteMeta;
  }, [remoteMeta]);
  useEffect(() => {
    localPlayerIdRef.current = localPlayerId;
  }, [localPlayerId]);
  useEffect(() => {
    onSendPositionRef.current = onSendPosition;
  }, [onSendPosition]);
  useEffect(() => {
    if (!remoteSnapshots) {
      remoteBufferRef.current.clear();
      return;
    }
    const now = performance.now();
    const myId = localPlayerIdRef.current;
    const buf = remoteBufferRef.current;
    for (const snap of remoteSnapshots) {
      if (myId && snap.id === myId) continue;
      const existing = buf.get(snap.id);
      if (existing) {
        buf.set(snap.id, {
          prev: existing.next,
          next: snap,
          receivedAt: now,
          animTime: existing.animTime,
        });
      } else {
        buf.set(snap.id, {
          prev: snap,
          next: snap,
          receivedAt: now,
          animTime: 0,
        });
      }
    }
  }, [remoteSnapshots]);

  useEffect(() => {
    obstaclesRef.current = obstacles;
  }, [obstacles]);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    scenarioRef.current = scenario;
  }, [scenario]);
  useEffect(() => {
    characterRef.current = character;
  }, [character]);
  useEffect(() => {
    nicknameRef.current = nickname;
  }, [nickname]);
  useEffect(() => {
    lastPlacedIdRef.current = lastPlacedId;
  }, [lastPlacedId]);
  useEffect(() => {
    selectedTypeRef.current = selectedObstacleType;
    // Revalida vista previa al cambiar tipo de obstáculo
    if (phaseRef.current === 'placing') {
      const clampedX = Math.max(
        PLACEMENT_MIN_X - 40,
        Math.min(PLACEMENT_MAX_X, previewXRef.current)
      );
      previewXRef.current = clampedX;
      const val = validateObstaclePlacement(
        { type: selectedObstacleType, x: clampedX },
        obstaclesRef.current
      );
      onPlaceSelectRef.current(clampedX, val);
    }
  }, [selectedObstacleType]);
  useEffect(() => {
    onRoundFinishRef.current = onRoundFinish;
  }, [onRoundFinish]);
  useEffect(() => {
    onRoundTimeoutRef.current = onRoundTimeout;
  }, [onRoundTimeout]);
  useEffect(() => {
    onHudUpdateRef.current = onHudUpdate;
  }, [onHudUpdate]);
  useEffect(() => {
    onToggleMuteRef.current = onToggleMute;
  }, [onToggleMute]);
  useEffect(() => {
    onPlaceSelectRef.current = onPlaceSelect;
  }, [onPlaceSelect]);
  useEffect(() => {
    placeCameraRef.current = placeCamera;
  }, [placeCamera]);

  // Reinicio de física al iniciar nueva ronda
  useEffect(() => {
    playerRef.current = createInitialPlayer(START_X);
    particlesRef.current = [];
    remoteBufferRef.current.clear();
    cameraXRef.current = 0;
    roundTimeRef.current = 0;
    finishedReportedRef.current = false;
    timeoutReportedRef.current = false;
    keysRef.current.jumpPressedQueue = false;
    touchRef.current.jumpPressedQueue = false;
  }, [roundKey]);

  // Al entrar a colocación, centra una vista cómoda y revalida
  useEffect(() => {
    if (phase === 'placing') {
      const startCam = 320;
      placeCameraRef.current = startCam;
      cameraXRef.current = startCam;
      const initialCenter = startCam + VIEWPORT_W * 0.5;
      const x = centerToObstacleX(selectedTypeRef.current, initialCenter);
      previewXRef.current = x;
      const val = validateObstaclePlacement(
        { type: selectedTypeRef.current, x },
        obstaclesRef.current
      );
      const raf = window.requestAnimationFrame(() => {
        setPlaceCamera(startCam);
        onPlaceSelectRef.current(x, val);
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [phase]);

  // Generador de partículas
  const spawnBurst = useCallback(
    (
      x: number,
      y: number,
      count: number,
      colors: string[],
      speed: number,
      gravity: number,
      shape: Particle['shape'] = 'circle',
      size = 5
    ) => {
      const list = particlesRef.current;
      for (let i = 0; i < count; i++) {
        const ang = -Math.PI * Math.random() - (shape === 'rect' ? 0.1 : 0);
        const spd = speed * (0.45 + Math.random() * 0.75);
        list.push({
          x,
          y,
          vx: Math.cos(ang) * spd + (Math.random() - 0.5) * 40,
          vy: Math.sin(ang) * spd - (shape === 'rect' ? 120 : 20),
          life: 0.45 + Math.random() * 0.45,
          maxLife: 0.9,
          size: size * (0.7 + Math.random() * 0.6),
          color: colors[i % colors.length],
          gravity,
          shape,
        });
      }
      if (list.length > 180) {
        list.splice(0, list.length - 180);
      }
    },
    []
  );

  // Controles de teclado
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'KeyM') {
        e.preventDefault();
        onToggleMuteRef.current();
        return;
      }

      if (phaseRef.current === 'placing') {
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
          e.preventDefault();
          setPlaceCamera((prev) => Math.max(0, prev - 140));
        } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
          e.preventDefault();
          setPlaceCamera((prev) => Math.min(MAX_CAMERA_X, prev + 140));
        }
        return;
      }

      if (
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'ArrowUp' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }

      soundEngine.unlock();

      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keysRef.current.left = true;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keysRef.current.right = true;
      if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space') {
        if (!keysRef.current.jumpHeld) {
          keysRef.current.jumpPressedQueue = true;
        }
        keysRef.current.jumpHeld = true;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keysRef.current.left = false;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keysRef.current.right = false;
      if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space') {
        keysRef.current.jumpHeld = false;
      }
    };

    const onBlur = () => {
      keysRef.current.left = false;
      keysRef.current.right = false;
      keysRef.current.jumpHeld = false;
      keysRef.current.jumpPressedQueue = false;
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Bucle principal (física con paso fijo + render HiDPI)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = VIEWPORT_W * dpr;
    canvas.height = VIEWPORT_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;

    const loop = (now: number) => {
      const frameDt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      accumulator += frameDt;
      ambientTimeRef.current += frameDt;

      const currentPhase = phaseRef.current;

      while (accumulator >= FIXED_DT) {
        accumulator -= FIXED_DT;

        if (currentPhase === 'racing') {
          roundTimeRef.current += FIXED_DT;

          const input = {
            left: keysRef.current.left || touchRef.current.left,
            right: keysRef.current.right || touchRef.current.right,
            jumpHeld: keysRef.current.jumpHeld || touchRef.current.jumpHeld,
            jumpPressed:
              keysRef.current.jumpPressedQueue || touchRef.current.jumpPressedQueue,
          };
          keysRef.current.jumpPressedQueue = false;
          touchRef.current.jumpPressedQueue = false;

          stepPlayerPhysics(
            playerRef.current,
            input,
            obstaclesRef.current,
            roundTimeRef.current,
            FIXED_DT,
            {
              onJump: () => {
                soundEngine.jump();
                spawnBurst(
                  playerRef.current.x + PLAYER_W / 2,
                  playerRef.current.y + 46,
                  5,
                  ['#FFF6E3', '#D9CFC0'],
                  75,
                  220,
                  'circle',
                  4.5
                );
              },
              onLand: () => soundEngine.land(),
              onBounce: (x, y) => {
                soundEngine.bounce();
                spawnBurst(x, y, 10, ['#FFE066', '#FFF3C4', '#FF9F68'], 180, 260, 'star', 6);
              },
              onMudSplash: (x, y) => {
                soundEngine.mud();
                spawnBurst(x, y - 2, 4, ['#6E472B', '#8C5E3B'], 95, 420, 'circle', 4);
              },
              onBonk: (x, y) => {
                soundEngine.bonk();
                spawnBurst(x, y - 14, 7, ['#FFD447', '#FFF4B8', '#FF9F68'], 155, 220, 'star', 6.5);
              },
              onStepDust: (x, y) => {
                spawnBurst(x, y - 2, 2, ['rgba(255,250,235,0.85)'], 38, -20, 'circle', 4);
              },
              onFinish: (finishTime) => {
                if (!finishedReportedRef.current) {
                  finishedReportedRef.current = true;
                  soundEngine.finish();
                  spawnBurst(
                    playerRef.current.x + 20,
                    GROUND_Y - 90,
                    28,
                    ['#E06A3B', '#2E7D5B', '#F2B84B', '#FFFFFF', '#5FA8E8'],
                    260,
                    380,
                    'rect',
                    8
                  );
                  onRoundFinishRef.current(finishTime);
                }
              },
            }
          );

          // Límite de tiempo de ronda
          if (
            !playerRef.current.finished &&
            roundTimeRef.current >= ROUND_TIME_LIMIT &&
            !timeoutReportedRef.current
          ) {
            timeoutReportedRef.current = true;
            onRoundTimeoutRef.current();
          }
        } else if (currentPhase === 'countdown') {
          playerRef.current.animTime += FIXED_DT;
        } else if (currentPhase === 'round_end' || currentPhase === 'podium') {
          stepPlayerPhysics(
            playerRef.current,
            { left: false, right: false, jumpHeld: false, jumpPressed: false },
            obstaclesRef.current,
            roundTimeRef.current,
            FIXED_DT
          );
        }

        // Actualizar partículas
        for (let i = particlesRef.current.length - 1; i >= 0; i--) {
          const p = particlesRef.current[i];
          p.life -= FIXED_DT;
          p.vy += p.gravity * FIXED_DT;
          p.x += p.vx * FIXED_DT;
          p.y += p.vy * FIXED_DT;
          if (p.life <= 0) particlesRef.current.splice(i, 1);
        }

        // Seguimiento suave de cámara
        if (currentPhase === 'placing') {
          cameraXRef.current +=
            (placeCameraRef.current - cameraXRef.current) * 0.22;
        } else {
          const targetCam = Math.max(
            0,
            Math.min(MAX_CAMERA_X, playerRef.current.x - VIEWPORT_W * 0.32)
          );
          cameraXRef.current += (targetCam - cameraXRef.current) * 0.14;
        }
      }

      // Enviar posición local al servidor (~10 veces por segundo en multijugador)
      if (
        currentPhase === 'racing' &&
        onSendPositionRef.current &&
        now - lastPosSendRef.current >= 100
      ) {
        lastPosSendRef.current = now;
        onSendPositionRef.current({
          x: Math.round(playerRef.current.x * 10) / 10,
          y: Math.round(playerRef.current.y * 10) / 10,
          vx: Math.round(playerRef.current.vx),
          vy: Math.round(playerRef.current.vy),
          facing: playerRef.current.facing,
          animState: playerRef.current.animState,
        });
      }

      // Actualizar HUD ~10 veces por segundo para evitar re-renders excesivos
      if (now - lastHudPushRef.current > 95) {
        lastHudPushRef.current = now;
        const progress = Math.max(
          0,
          Math.min(1, (playerRef.current.x - START_X) / (3440 - START_X))
        );
        onHudUpdateRef.current(
          roundTimeRef.current,
          progress,
          playerRef.current.dizzyTimer > 0,
          playerRef.current.mudSlowed
        );
      }

      // Interpolar jugadores remotos entre snapshots de 10 Hz
      const remotePlayers: RemotePlayerRenderItem[] = [];
      const metaMap = remoteMetaRef.current;
      if (metaMap && currentPhase !== 'placing') {
        for (const [id, entry] of remoteBufferRef.current.entries()) {
          const info = metaMap[id];
          if (!info) continue;
          entry.animTime += frameDt;
          const alpha = Math.min(1, Math.max(0, (now - entry.receivedAt) / 100));
          const interp = interpolateRemotePlayer(entry.prev, entry.next, alpha);
          remotePlayers.push({
            id,
            nickname: info.nickname,
            character: info.character,
            x: interp.x,
            y: interp.y,
            facing: interp.facing,
            animState: interp.animState,
            animTime: entry.animTime,
            finished: interp.finished,
          });
        }
      }

      let preview: PlacementPreview | null = null;
      if (currentPhase === 'placing') {
        preview = {
          type: selectedTypeRef.current,
          x: previewXRef.current,
          validation: validateObstaclePlacement(
            { type: selectedTypeRef.current, x: previewXRef.current },
            obstaclesRef.current
          ),
        };
      }

      renderGameScene({
        ctx,
        scenario: scenarioRef.current,
        cameraX: cameraXRef.current,
        roundTime: roundTimeRef.current,
        ambientTime: ambientTimeRef.current,
        obstacles: obstaclesRef.current,
        player: playerRef.current,
        character: characterRef.current,
        nickname: nicknameRef.current,
        particles: particlesRef.current,
        remotePlayers,
        lastPlacedId: lastPlacedIdRef.current,
        placementMode: currentPhase === 'placing',
        placementPreview: preview,
      });

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [spawnBurst]);

  // Utilidad para traducir puntero -> coordenada X del mundo
  const clientXToWorldX = useCallback((clientX: number): number => {
    const canvas = canvasRef.current;
    if (!canvas) return 0;
    const rect = canvas.getBoundingClientRect();
    const norm = (clientX - rect.left) / Math.max(1, rect.width);
    return cameraXRef.current + norm * VIEWPORT_W;
  }, []);

  const updatePlacementAtClientX = useCallback(
    (clientX: number) => {
      const worldX = clientXToWorldX(clientX);
      const x = centerToObstacleX(selectedTypeRef.current, worldX);
      const clampedX = Math.max(
        180,
        Math.min(TRACK_LENGTH - OBSTACLE_DEFS[selectedTypeRef.current].footprintWidth - 60, x)
      );
      previewXRef.current = clampedX;
      const val = validateObstaclePlacement(
        { type: selectedTypeRef.current, x: clampedX },
        obstaclesRef.current
      );
      onPlaceSelectRef.current(clampedX, val);
    },
    [clientXToWorldX]
  );

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase !== 'placing') return;
    soundEngine.unlock();
    draggingRef.current = {
      active: true,
      startClientX: e.clientX,
      startCam: placeCameraRef.current,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase !== 'placing') return;
    if (draggingRef.current.active) {
      const dx = e.clientX - draggingRef.current.startClientX;
      if (Math.abs(dx) > 6) {
        draggingRef.current.moved = true;
        const canvas = canvasRef.current;
        const scale = canvas ? VIEWPORT_W / Math.max(1, canvas.getBoundingClientRect().width) : 1;
        const nextCam = Math.max(
          0,
          Math.min(MAX_CAMERA_X, draggingRef.current.startCam - dx * scale)
        );
        setPlaceCamera(nextCam);
        placeCameraRef.current = nextCam;
      }
      return;
    }
    updatePlacementAtClientX(e.clientX);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase !== 'placing') return;
    if (draggingRef.current.active && !draggingRef.current.moved) {
      updatePlacementAtClientX(e.clientX);
    }
    draggingRef.current.active = false;
  };

  // Handlers de controles táctiles
  const bindTouch = (dir: 'left' | 'right' | 'jump') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      soundEngine.unlock();
      e.currentTarget.setPointerCapture(e.pointerId);
      if (dir === 'left') touchRef.current.left = true;
      if (dir === 'right') touchRef.current.right = true;
      if (dir === 'jump') {
        if (!touchRef.current.jumpHeld) touchRef.current.jumpPressedQueue = true;
        touchRef.current.jumpHeld = true;
      }
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      if (dir === 'left') touchRef.current.left = false;
      if (dir === 'right') touchRef.current.right = false;
      if (dir === 'jump') touchRef.current.jumpHeld = false;
    },
    onPointerCancel: () => {
      if (dir === 'left') touchRef.current.left = false;
      if (dir === 'right') touchRef.current.right = false;
      if (dir === 'jump') touchRef.current.jumpHeld = false;
    },
  });

  return (
    <div className="canvas-stage">
      <div className="canvas-frame">
        <canvas
          ref={canvasRef}
          className={`game-canvas ${phase === 'placing' ? 'is-placing' : ''}`}
          aria-label="Pista de obstáculos de El Gran Desafío"
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
        />

        {showTouchControls && (phase === 'racing' || phase === 'countdown') && (
          <div className="touch-overlay" aria-label="Controles táctiles">
            <div className="touch-group">
              <button
                type="button"
                id="btn-touch-left"
                className="touch-btn"
                aria-label="Correr a la izquierda"
                {...bindTouch('left')}
              >
                ◀
              </button>
              <button
                type="button"
                id="btn-touch-right"
                className="touch-btn"
                aria-label="Correr a la derecha"
                {...bindTouch('right')}
              >
                ▶
              </button>
            </div>
            <button
              type="button"
              id="btn-touch-jump"
              className="touch-btn touch-btn-jump"
              aria-label="Saltar"
              {...bindTouch('jump')}
            >
              SALTAR
            </button>
          </div>
        )}
      </div>

      {phase === 'placing' && (
        <div className="place-pan-bar">
          <button
            type="button"
            className="btn-soft"
            onClick={() => setPlaceCamera((c) => Math.max(0, c - 360))}
            aria-label="Mover cámara a la izquierda"
          >
            ← Izquierda
          </button>
          <input
            type="range"
            min={0}
            max={MAX_CAMERA_X}
            value={Math.round(placeCamera)}
            onChange={(e) => {
              const val = Number(e.target.value);
              setPlaceCamera(val);
              placeCameraRef.current = val;
            }}
            aria-label="Recorrer la pista"
            className="pan-slider"
          />
          <button
            type="button"
            className="btn-soft"
            onClick={() => setPlaceCamera((c) => Math.min(MAX_CAMERA_X, c + 360))}
            aria-label="Mover cámara a la derecha"
          >
            Derecha →
          </button>
        </div>
      )}
    </div>
  );
}
