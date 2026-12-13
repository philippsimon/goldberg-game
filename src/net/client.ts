/**
 * The game's side of the multiplayer connection (REQ-060): JSON messages
 * over a browser WebSocket to the test server.
 */

import { type ClientMessage, DEFAULT_SERVER, type ServerMessage } from './protocol.ts';

declare const __GAME_SERVER__: string | undefined;

/** The public test server built into this copy (REQ-084), or ''. */
export const PUBLIC_SERVER: string = typeof __GAME_SERVER__ === 'string' ? __GAME_SERVER__ : '';

/**
 * Server address: `?server=` if given; on a page served over https the
 * public test server built in (REQ-084), if any; else port 8787 on the
 * host that served the game, so a tablet in the same network can join a
 * test server on the developer's computer.
 */
export function serverUrl(search: string, hostname: string, secure = false, publicServer = PUBLIC_SERVER): string {
  const given = new URLSearchParams(search).get('server');
  if (given && /^wss?:\/\//.test(given)) return given;
  if (secure && publicServer) return publicServer;
  return hostname ? `ws://${hostname}:8787` : DEFAULT_SERVER;
}

/**
 * How long to wait for the server, ms: a hosted server (wss) may first
 * have to wake up, which takes about a minute on a free plan (REQ-084).
 */
export function connectTimeout(url: string): number {
  return url.startsWith('wss://') ? 90_000 : 5000;
}

/**
 * Invitation link to a group game (REQ-085): this page with only the
 * chosen server kept and `join=<code>`; nothing personal goes into it.
 */
export function inviteLink(href: string, code: string): string {
  const u = new URL(href);
  const server = u.searchParams.get('server');
  u.search = '';
  u.hash = '';
  if (server) u.searchParams.set('server', server);
  u.searchParams.set('join', code);
  return u.toString();
}

/** The six-digit code of an invitation link (REQ-085), or null. */
export function joinCodeFrom(search: string): string | null {
  const code = (new URLSearchParams(search).get('join') ?? '').replace(/\s/g, '');
  return /^\d{6}$/.test(code) ? code : null;
}

/** The address without `join=`, so a reload does not join again. */
export function withoutJoin(href: string): string {
  const u = new URL(href);
  u.searchParams.delete('join');
  return u.toString();
}

/** Minutes and seconds left, e.g. 4:05 (REQ-065). */
export function formatTime(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export class NetClient {
  private constructor(
    private readonly socket: WebSocket,
    onMessage: (msg: ServerMessage) => void,
    onClose: () => void,
  ) {
    socket.onmessage = (e) => {
      try {
        onMessage(JSON.parse(String(e.data)) as ServerMessage);
      } catch {
        // Ignore malformed messages.
      }
    };
    socket.onclose = onClose;
  }

  /** Connect; rejects when the server cannot be reached. */
  static connect(url: string, onMessage: (msg: ServerMessage) => void, onClose: () => void): Promise<NetClient> {
    return new Promise((resolve, reject) => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
        return;
      }
      const timer = setTimeout(() => {
        socket.close();
        reject(new Error('timeout'));
      }, connectTimeout(url));
      socket.onopen = () => {
        clearTimeout(timer);
        resolve(new NetClient(socket, onMessage, onClose));
      };
      socket.onerror = () => {
        clearTimeout(timer);
        reject(new Error('unreachable'));
      };
    });
  }

  get open(): boolean {
    return this.socket.readyState === WebSocket.OPEN;
  }

  send(msg: ClientMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(msg));
  }

  close(): void {
    this.socket.onclose = null;
    this.socket.close();
  }
}
