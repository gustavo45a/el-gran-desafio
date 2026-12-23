import type {
  CharacterDef,
  CharacterId,
  ObstacleDef,
  ObstacleType,
  ScenarioDef,
  ScenarioId,
} from './types';

// Dimensiones lógicas del mundo y del viewport (escalado HiDPI)
export const VIEWPORT_W = 960;
export const VIEWPORT_H = 540;
export const WORLD_HEIGHT = 540;
export const TRACK_LENGTH = 3600;
export const GROUND_Y = 420;
export const START_X = 120;
export const FINISH_X = 3440;

// Zonas seguras donde no se pueden colocar obstáculos
export const SAFE_START_MAX_X = 400;
export const SAFE_FINISH_MIN_X = 3220;
export const PLACEMENT_MIN_X = 420;
export const PLACEMENT_MAX_X = 3200;

// Reglas de carrera y sala
export const TOTAL_ROUNDS = 5;
export const ROUND_TIME_LIMIT = 45; // segundos
export const COUNTDOWN_SECONDS = 3;
export const POS_SYNC_HZ = 10;
export const MAX_PLAYERS = 8;
export const MIN_PLAYERS = 2;
export const ROOM_TTL_SECONDS = 7200; // 2 horas

// Física idéntica para los 6 personajes
export const FIXED_DT = 1 / 60;
export const PLAYER_W = 34;
export const PLAYER_H = 48;
export const MAX_SPEED = 310;
export const MUD_SPEED = 150;
export const GROUND_ACCEL = 2200;
export const AIR_ACCEL = 1500;
export const GROUND_FRICTION = 1900;
export const AIR_DRAG = 320;
export const GRAVITY = 1650;
export const MAX_FALL_SPEED = 860;
export const JUMP_VEL = -610;
export const MUD_JUMP_VEL = -490;
export const MUSHROOM_VEL = -820;
export const JUMP_CUT_FACTOR = 0.52;
export const COYOTE_MS = 110;
export const JUMP_BUFFER_MS = 120;
export const DIZZY_DURATION = 0.85;
export const INVULN_DURATION = 1.15;

// Alcance conservador de salto normal para validar accesibilidad de la pista
export const CONSERVATIVE_JUMP_REACH = 195;
export const MIN_GAP_BETWEEN_PITS = 105;
export const MIN_MUD_TO_PIT = 90;
export const MIN_LOG_TO_PIT = 75;
export const MIN_OBSTACLE_SPACING = 34;

export const CHARACTER_ORDER: CharacterId[] = [
  'fox',
  'wolf',
  'cat',
  'raccoon',
  'rabbit',
  'owl',
];

export const CHARACTERS: Record<CharacterId, CharacterDef> = {
  fox: {
    id: 'fox',
    name: 'Zorro',
    tagline: 'Ágil cola de fuego',
    primary: '#E86A2C',
    secondary: '#C94D19',
    belly: '#FFF2DF',
    accent: '#2D2420',
    earInner: '#FFD0B0',
    nose: '#231D1A',
    eye: '#1E1A18',
  },
  wolf: {
    id: 'wolf',
    name: 'Lobo',
    tagline: 'Aullido veloz',
    primary: '#64768E',
    secondary: '#455469',
    belly: '#E6EDF5',
    accent: '#2B3647',
    earInner: '#B7C6D8',
    nose: '#1E2530',
    eye: '#F6B93B',
  },
  cat: {
    id: 'cat',
    name: 'Gato',
    tagline: 'Caída con estilo',
    primary: '#F0A83C',
    secondary: '#C97C18',
    belly: '#FFF7E8',
    accent: '#9C5B12',
    earInner: '#F9B8BE',
    nose: '#E07A85',
    eye: '#247A5E',
  },
  raccoon: {
    id: 'raccoon',
    name: 'Mapache',
    tagline: 'Antifaz travieso',
    primary: '#8B7D72',
    secondary: '#5B4E46',
    belly: '#EAE2DA',
    accent: '#302925',
    earInner: '#D6C4B8',
    nose: '#201B18',
    eye: '#1D1816',
  },
  rabbit: {
    id: 'rabbit',
    name: 'Conejo',
    tagline: 'Orejas saltarinas',
    primary: '#F2E7DC',
    secondary: '#D4BFA9',
    belly: '#FFFFFF',
    accent: '#C48C78',
    earInner: '#F4A6B4',
    nose: '#E07F91',
    eye: '#3B2C28',
  },
  owl: {
    id: 'owl',
    name: 'Búho',
    tagline: 'Plumas nocturnas',
    primary: '#2F8F8B',
    secondary: '#1F6461',
    belly: '#E3F3EE',
    accent: '#F0B645',
    earInner: '#8FD1CC',
    nose: '#E89B2D',
    eye: '#16292B',
  },
};

export const SCENARIO_ORDER: ScenarioId[] = ['forest', 'snow', 'city'];

export const SCENARIOS: Record<ScenarioId, ScenarioDef> = {
  forest: {
    id: 'forest',
    name: 'Bosque',
    description: 'Pinos soleados, musgo fresco y rayos de luz',
    skyTop: '#7BC9E8',
    skyMid: '#B9E6D8',
    skyBottom: '#F5EED2',
    groundTop: '#5FA848',
    groundEdge: '#3F7C31',
    groundBody: '#8C5C38',
    groundDetail: '#6C4326',
    accentColor: '#3E8A37',
  },
  snow: {
    id: 'snow',
    name: 'Montaña Nevada',
    description: 'Cumbres blancas, abetos escarchados y brisa fría',
    skyTop: '#5C98C9',
    skyMid: '#A8D0EA',
    skyBottom: '#EEF6FB',
    groundTop: '#F4F9FD',
    groundEdge: '#B9D6EA',
    groundBody: '#6E7F91',
    groundDetail: '#536475',
    accentColor: '#3B7EA8',
  },
  city: {
    id: 'city',
    name: 'Ciudad de Noche',
    description: 'Horizonte cálido, faroles ámbar y luna creciente',
    skyTop: '#16243D',
    skyMid: '#243B5E',
    skyBottom: '#D68A4F',
    groundTop: '#4A5563',
    groundEdge: '#2E3742',
    groundBody: '#242B35',
    groundDetail: '#3A4452',
    accentColor: '#E8A543',
  },
};

export const OBSTACLE_ORDER: ObstacleType[] = [
  'log',
  'mud',
  'yarn',
  'branch',
  'pit',
  'mushroom',
];

export const OBSTACLE_DEFS: Record<ObstacleType, ObstacleDef> = {
  log: {
    type: 'log',
    name: 'Tronco',
    hint: 'Puedes saltar encima o te marea si chocas de frente',
    width: 76,
    height: 48,
    footprintWidth: 76,
    isHazard: true,
  },
  mud: {
    type: 'mud',
    name: 'Charco de lodo',
    hint: 'Frena tu carrera mientras lo pisas',
    width: 150,
    height: 16,
    footprintWidth: 150,
    isHazard: true,
  },
  yarn: {
    type: 'yarn',
    name: 'Bola de estambre',
    hint: 'Rueda de lado a lado y deja mareado al tocarla',
    width: 48,
    height: 48,
    footprintWidth: 210, // rango de patrulla completo (±81 desde el centro)
    isHazard: true,
  },
  branch: {
    type: 'branch',
    name: 'Rama móvil',
    hint: 'Sube y baja; calcula tu paso o salta a tiempo',
    width: 96,
    height: 24,
    footprintWidth: 96,
    isHazard: true,
  },
  pit: {
    type: 'pit',
    name: 'Hueco',
    hint: '¡Sáltalo! Si caes, reapareces mareado antes del borde',
    width: 118,
    height: 140,
    footprintWidth: 118,
    isHazard: true,
  },
  mushroom: {
    type: 'mushroom',
    name: 'Trampolín de hongo',
    hint: 'Te lanza muy alto para esquivar peligros',
    width: 68,
    height: 42,
    footprintWidth: 68,
    isHazard: false,
  },
};

export const YARN_PATROL_RADIUS = 81;
export const YARN_RADIUS = 24;
export const YARN_SPEED = 1.65; // rad/s

export const BRANCH_BASE_OFFSET_Y = 74; // centro vertical sobre el suelo
export const BRANCH_SWING_AMP = 50; // amplitud arriba/abajo
export const BRANCH_SPEED = 2.05; // rad/s
