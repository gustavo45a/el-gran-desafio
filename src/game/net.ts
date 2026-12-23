import type { ClientToServerMsg, ServerToClientMsg } from './types';

export function getDefaultWsUrl(): string {
  const configured = process.env.NEXT_PUBLIC_WS_URL?.trim();
  if (configured) return configured;
  if (typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}`;
  }
  return 'ws://localhost:4000';
}

export interface RoomClientHandlers {
  onOpen?: () => void;
  onMessage?: (msg: ServerToClientMsg) => void;
  onClose?: () => void;
  onError?: () => void;
}

export class RoomClient {
  private ws: WebSocket | null = null;
  private handlers: RoomClientHandlers;
  private url: string;

  constructor(handlers: RoomClientHandlers, url: string = getDefaultWsUrl()) {
    this.handlers = handlers;
    this.url = url;
  }

  public connect(): void {
    this.close();
    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.handlers.onOpen?.();
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws || typeof event.data !== 'string') return;
      try {
        const parsed = JSON.parse(event.data) as ServerToClientMsg;
        if (parsed && typeof parsed === 'object' && 'type' in parsed) {
          this.handlers.onMessage?.(parsed);
        }
      } catch {
        // Ignorar paquetes malformados
      }
    });

    ws.addEventListener('error', () => {
      if (this.ws !== ws) return;
      this.handlers.onError?.();
    });

    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.handlers.onClose?.();
    });
  }

  public send(msg: ClientToServerMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public isOpen(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public close(): void {
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // Ignorar errores al cerrar
      }
    }
  }
}
