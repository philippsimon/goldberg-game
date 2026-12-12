/**
 * The game's side of the multiplayer connection (REQ-060): JSON messages
 * over a browser WebSocket to the test server.
 */

import { type ClientMessage, DEFAULT_SERVER, type ServerMessage } from './protocol.ts';

/**
 * Server address: `?server=` if given, else port 8787 on the host that
 * served the game, so a tablet in the same network can join a test
 * server on the developer's computer.
 */
export function serverUrl(search: string, hostname: string): string {
  const given = new URLSearchParams(search).get('server');
  if (given && /^wss?:\/\//.test(given)) return given;
  return hostname ? `ws://${hostname}:8787` : DEFAULT_SERVER;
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
      }, 5000);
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

  send(msg: ClientMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(msg));
  }

  close(): void {
    this.socket.onclose = null;
    this.socket.close();
  }
}
