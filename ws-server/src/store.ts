import { Redis as UpstashRedis } from '@upstash/redis';
import { Redis as IoRedis } from 'ioredis';
import { ROOM_TTL_SECONDS } from './validation.js';

export interface PersistedRoomSnapshot {
  code: string;
  scenario: string;
  scenarioChoice: string;
  seed: number;
  round: number;
  totalRounds: number;
  phase: string;
  obstacles: unknown[];
  players: unknown[];
  expiresAt: number;
}

class RoomStore {
  private ioredis: IoRedis | null = null;
  private upstash: UpstashRedis | null = null;
  private memory = new Map<string, { data: PersistedRoomSnapshot; expiresAt: number }>();

  constructor() {
    const redisUrl = process.env.REDIS_URL?.trim();
    const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
    const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

    if (redisUrl) {
      const client = new IoRedis(redisUrl, {
        lazyConnect: false,
        maxRetriesPerRequest: 2,
      });
      client.on('error', () => {
        // Silencioso para no exponer URLs, credenciales ni datos de jugadores en logs
      });
      this.ioredis = client;
    } else if (upstashUrl && upstashToken) {
      this.upstash = new UpstashRedis({ url: upstashUrl, token: upstashToken });
    }
  }

  public isUsingRedis(): boolean {
    return this.ioredis !== null || this.upstash !== null;
  }

  public async saveRoom(snapshot: PersistedRoomSnapshot): Promise<void> {
    const key = `room:${snapshot.code}`;
    if (this.ioredis) {
      try {
        await this.ioredis.set(key, JSON.stringify(snapshot), 'EX', ROOM_TTL_SECONDS);
        return;
      } catch {
        // Fallback silencioso a memoria local
      }
    } else if (this.upstash) {
      try {
        await this.upstash.set(key, snapshot, { ex: ROOM_TTL_SECONDS });
        return;
      } catch {
        // Fallback silencioso a memoria local
      }
    }
    this.memory.set(key, {
      data: snapshot,
      expiresAt: Date.now() + ROOM_TTL_SECONDS * 1000,
    });
  }

  public async loadRoom(code: string): Promise<PersistedRoomSnapshot | null> {
    const key = `room:${code}`;
    if (this.ioredis) {
      try {
        const raw = await this.ioredis.get(key);
        return raw ? (JSON.parse(raw) as PersistedRoomSnapshot) : null;
      } catch {
        return null;
      }
    } else if (this.upstash) {
      try {
        const res = await this.upstash.get<PersistedRoomSnapshot>(key);
        return res ?? null;
      } catch {
        return null;
      }
    }
    const entry = this.memory.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.memory.delete(key);
      return null;
    }
    return entry.data;
  }

  public async deleteRoom(code: string): Promise<void> {
    const key = `room:${code}`;
    if (this.ioredis) {
      try {
        await this.ioredis.del(key);
      } catch {
        // Ignorar errores de red al limpiar
      }
    } else if (this.upstash) {
      try {
        await this.upstash.del(key);
      } catch {
        // Ignorar errores de red al limpiar
      }
    }
    this.memory.delete(key);
  }
}

export const roomStore = new RoomStore();
