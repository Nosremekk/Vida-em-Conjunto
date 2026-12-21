import { API_BASE_URL } from './client';

export interface WsEnvelope {
  event: string;
  ts: string;
  payload: Record<string, unknown>;
}

type WsListener = (envelope: WsEnvelope) => void;

function buildWsUrl(token: string): string {
  const wsBase = API_BASE_URL.replace(/^http:\/\//, 'ws://').replace(/^https:\/\//, 'wss://');
  return `${wsBase}/ws/v1?token=${encodeURIComponent(token)}`;
}

export class RealtimeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<WsListener>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private currentToken: string | null = null;
  private closedManually = false;

  connect(token: string): void {
    this.closedManually = false;
    this.currentToken = token;
    this.openSocket();
  }

  disconnect(): void {
    this.closedManually = true;
    this.currentToken = null;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  subscribe(listener: WsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  send(event: string, payload: Record<string, unknown> = {}): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ event, payload }));
    }
  }

  private openSocket(): void {
    if (!this.currentToken) return;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    try {
      const ws = new WebSocket(buildWsUrl(this.currentToken));
      this.ws = ws;

      ws.onopen = () => {
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          this.send('ping');
        }, 25000);
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as WsEnvelope;
          if (parsed && typeof parsed.event === 'string') {
            this.listeners.forEach((listener) => listener(parsed));
          }
        } catch {
          // Ignora frame malformado
        }
      };

      ws.onclose = () => {
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (!this.closedManually && this.currentToken) {
          this.reconnectTimer = setTimeout(() => this.openSocket(), 4000);
        }
      };
    } catch {
      if (!this.closedManually && this.currentToken) {
        this.reconnectTimer = setTimeout(() => this.openSocket(), 5000);
      }
    }
  }
}

export const realtime = new RealtimeClient();
