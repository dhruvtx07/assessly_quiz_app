import { io, Socket } from "socket.io-client";

/**
 * Socket.IO must talk to the SAME origin that issued the auth cookies.
 *
 * - Dev with VITE_API_URL set (e.g. http://localhost:4000/api/v1): the browser
 *   talks to the backend directly, so cookies live on :4000 - connect to :4000.
 *   (Connecting to "/" would go through the Vite dev server and neither carry
 *   those cookies nor, with a stale proxy target, reach the backend at all.)
 * - Dev with VITE_API_URL empty: requests go through the Vite proxy, so
 *   cookies live on the dev-server origin - connect to "/".
 * - Production: VITE_API_URL points at the deployed API - connect there.
 */
function resolveSocketUrl(): string {
  const apiUrl = import.meta.env.VITE_API_URL as string | undefined;
  if (!apiUrl) return "/";
  try {
    return new URL(apiUrl, window.location.origin).origin;
  } catch {
    return "/";
  }
}

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io(resolveSocketUrl(), {
      // Auth rides on the httpOnly access_token cookie.
      withCredentials: true,
      autoConnect: false,
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
  }
  return socket;
}

export function connectSocket(): Socket {
  const s = getSocket();
  if (!s.connected) s.connect();
  return s;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
