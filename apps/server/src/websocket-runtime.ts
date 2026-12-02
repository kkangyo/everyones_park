import { WebSocket } from "ws";

// Colyseus checks WebSocket.OPEN during reconnection. Node 20 does not expose
// WebSocket globally, so use the same implementation as the server transport.
if (!("WebSocket" in globalThis)) {
  Object.defineProperty(globalThis, "WebSocket", { value: WebSocket, configurable: true, writable: true });
}
