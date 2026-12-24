import { io } from "socket.io-client";
import { API_URL, tokenSesion } from "./api";

let tokenDelHandshake = null;

// Crear la conexión con el servidor.
// auth es una función: Socket.IO la llama en cada conexión y reconexión,
// así siempre envía el token de la sesión actual (o ninguno si es anónimo).
// Solo WebSocket: es una única conexión TCP que se queda en la misma réplica de Realtime.
// Con long-polling cada petición podría caer en otra réplica y la sesión se perdería.
const socket = io(API_URL, {
  autoConnect: false,
  transports: ["websocket"],
  auth: (cb) => {
    tokenDelHandshake = tokenSesion();
    cb(tokenDelHandshake ? { token: tokenDelHandshake } : {});
  },
});

// Si la sesión cambió (login, logout), se reconecta para que el backend
// asigne las salas correctas al socket.
export function reconectarSiCambioSesion() {
  if ((socket.connected || socket.active) && tokenDelHandshake !== tokenSesion()) {
    socket.disconnect();
    socket.connect();
  }
}

export default socket;
