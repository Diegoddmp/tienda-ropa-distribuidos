// Datos operativos del panel (pedidos e inventario) y su sincronización en tiempo real.
// Vive en AdminLayout: hay una sola suscripción para todas las secciones.
// Los avisos de compras y stock los muestra la campana (features/notifications).
import { useCallback, useEffect, useRef, useState } from "react";
import socket from "../../shared/api/socket";
import { listarPedidos } from "../orders/ordersApi";
import { listarConversaciones } from "../delivery/deliveryApi";
import { listarInventario } from "./inventarioApi";

export function useOperacionTienda() {
  const [conectado, setConectado] = useState(false);
  const [pedidos, setPedidos] = useState([]);
  const [conversaciones, setConversaciones] = useState([]);
  const [inventario, setInventario] = useState([]);
  const [errorInventario, setErrorInventario] = useState("");
  const inventarioRequestRef = useRef(0);
  const conversacionesRequestRef = useRef(0);

  // Consultar los pedidos guardados en PostgreSQL
  const obtenerPedidos = useCallback(async () => {
    try {
      const respuesta = await listarPedidos();

      if (!respuesta.ok) {
        throw new Error("No se pudieron consultar los pedidos");
      }

      const datos = await respuesta.json();
      setPedidos(datos);

    } catch (error) {
      console.error("Error al obtener pedidos:", error);
    }
  }, []);

  // Chats con los clientes: el último mensaje de cada pedido y lo que falta por leer
  const obtenerConversaciones = useCallback(async () => {
    const requestId = ++conversacionesRequestRef.current;
    try {
      const datos = await listarConversaciones();
      if (requestId === conversacionesRequestRef.current) setConversaciones(datos);
    } catch (error) {
      console.error("Error al obtener mensajes:", error);
    }
  }, []);

  // Consultar inventario de todos los productos
  const obtenerInventario = useCallback(async () => {
    // Una respuesta antigua no debe sobrescribir una consulta más reciente.
    const requestId = ++inventarioRequestRef.current;
    try {
      const respuesta = await listarInventario();

      if (!respuesta.ok) {
        throw new Error("No se pudo consultar el inventario");
      }

      const datos = await respuesta.json();
      if (requestId !== inventarioRequestRef.current) return;

      setInventario(datos);
      setErrorInventario("");

    } catch (error) {
      if (requestId !== inventarioRequestRef.current) return;
      console.error("Error al obtener inventario:", error);
      setErrorInventario("No se pudo sincronizar el inventario. Se conservan los últimos datos recibidos.");
    }
  }, []);

  // Conexión con Socket.IO
  useEffect(() => {

    const conectar = () => {
      setConectado(true);

      // Sincronizar datos al reconectarse
      obtenerPedidos();
      obtenerInventario();
      obtenerConversaciones();
    };

    const desconectar = () => {
      setConectado(false);
    };

    socket.on("connect", conectar);
    socket.on("disconnect", desconectar);
    socket.on("order:new", obtenerPedidos);
    socket.on("order:status", obtenerPedidos);
    const eventosChat = ["order:message", "order:read", "order:status"];
    eventosChat.forEach((evento) => socket.on(evento, obtenerConversaciones));

    // Escuchar cambios de inventario
    socket.on("inventory:update", obtenerInventario);

    // Consultar datos iniciales (fuera del cuerpo del efecto, como en MisPedidos)
    Promise.resolve().then(() => {
      obtenerPedidos();
      obtenerInventario();
      obtenerConversaciones();
      setConectado(socket.connected);
    });
    socket.connect();

    return () => {
      socket.off("connect", conectar);
      socket.off("disconnect", desconectar);
      socket.off("order:new", obtenerPedidos);
      socket.off("order:status", obtenerPedidos);
      eventosChat.forEach((evento) => socket.off(evento, obtenerConversaciones));
      socket.off("inventory:update", obtenerInventario);

      // La conexión es compartida; otras vistas pueden seguir utilizándola.
    };

  }, [obtenerPedidos, obtenerInventario, obtenerConversaciones]);

  return {
    conectado, pedidos, conversaciones, inventario, errorInventario,
    obtenerPedidos, obtenerInventario,
  };
}
