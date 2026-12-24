import { io } from "socket.io-client";
import { API_URL, tokenSesion } from "./api";

let tokenDelHandshake = null;

// Crear la conexión con el servidor.
// auth es una función: Socket.IO la llama en cada conexión y reconexión,
// así siempre envía el token de la sesión actual (o ninguno si es anónimo).
const socket = io(API_URL, {
  autoConnect: false,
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
