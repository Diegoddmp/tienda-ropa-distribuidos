import { useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { readApiError, publicErrorMessage } from "../../shared/api/apiError";
import { useAuth } from "../auth/AuthContext";
import { cambiarEstadoPedido } from "../orders/ordersApi";
import { etiquetaPago } from "../orders/estadoPago";
import { ETIQUETAS_ESTADO, esEstadoFinal, siguientesEstados } from "./transiciones";

const ACCIONES = {
  preparando: "Preparar", entregado: "Marcar entregado", cancelado: "Cancelar",
};

// Un botón por cada paso permitido: el pedido avanza con un clic.
function CambioEstado({ pedido, puede, ocupado, alCambiar }) {
  if (esEstadoFinal(pedido.estado)) return <span className="admin-panel__date">Finalizado</span>;
  return (
    <div className="admin-catalogo__acciones">
      {pedido.estado === "preparando" && <Link className="admin-catalogo__boton admin-catalogo__boton--principal" to={`/admin/repartos?pedido=${pedido.id}`}>Elegir repartidor</Link>}
      {siguientesEstados(pedido.estado, puede).map((estado) => (
        <button key={estado} type="button" disabled={ocupado} aria-label={`${ACCIONES[estado]}: pedido #${pedido.id}`} onClick={() => alCambiar(pedido.id, estado)}
          className={`admin-catalogo__boton admin-catalogo__boton--${estado === "cancelado" ? "peligro" : "principal"}`}>{ACCIONES[estado]}</button>
      ))}
    </div>
  );
}

export default function AdminPedidos() {
  const { puede } = useAuth();
  const { pedidos, obtenerPedidos } = useOutletContext();
  const [errorEstado, setErrorEstado] = useState("");
  const [ocupado, setOcupado] = useState(null);

  // Actualizar el estado de los pedidos en PostgreSQL
  const cambiarEstado = async (id, nuevoEstado) => {
    setErrorEstado("");
    if (nuevoEstado === "cancelado" && !window.confirm(`¿Cancelar el pedido #${id}? El stock se devolverá al inventario y un pago aprobado pasará a reembolsado (simulado).`)) return;
    setOcupado(id);
    try {
      const respuesta = await cambiarEstadoPedido(id, { estado: nuevoEstado });

      if (!respuesta.ok) {
        throw await readApiError(respuesta, "No se pudo actualizar el estado del pedido.");
      }

      await obtenerPedidos();

    } catch (error) {
      console.error("Error al cambiar estado:", error);
      setErrorEstado(publicErrorMessage(error, "No se pudo actualizar el estado del pedido. Vuelve a intentarlo."));
    } finally {
      setOcupado(null);
    }
  };

  return (
    <>
      {errorEstado && (
        <div className="admin-panel__notification admin-panel__notification--error" role="alert">
          <div className="admin-panel__notification-copy"><strong>{errorEstado}</strong></div>
          <button className="admin-panel__dismiss" type="button" onClick={() => setErrorEstado("")} aria-label="Cerrar error de actualización">Cerrar <span aria-hidden="true">×</span></button>
        </div>
      )}

      <section className="admin-panel__section" aria-labelledby="admin-panel-orders-title">
        <div className="admin-panel__section-header">
          <div><h2 id="admin-panel-orders-title" className="admin-panel__section-title">Pedidos recibidos</h2><p>Los pedidos pagados se preparan solos. Tú decides con qué repartidor salen, en la ventana Repartos.</p></div>
          <span className="admin-panel__count">{pedidos.length} pedidos</span>
        </div>
        <div className="admin-panel__table-scroll" role="region" aria-label="Tabla de pedidos; desplaza horizontalmente para ver todas las columnas" tabIndex={0}>
          <table className="admin-panel__table admin-panel__table--orders">
            <thead><tr><th scope="col">ID</th><th scope="col">Cliente</th><th scope="col">Total</th><th scope="col">Pago</th><th scope="col">Estado</th><th scope="col">Fecha</th><th scope="col">Acción</th></tr></thead>
            <tbody>
              {pedidos.length === 0 && (<tr><td colSpan={7} className="admin-panel__empty"><strong>Aún no hay pedidos</strong><span>Las nuevas compras aparecerán aquí automáticamente.</span></td></tr>)}
              {pedidos.map((pedido) => (
                <tr key={pedido.id}>
                  <td className="admin-panel__order-id">#{pedido.id}<br /><Link to={`/admin/pedidos/${pedido.id}`}>Mapa y chat</Link></td>
                  <td className="admin-panel__primary-cell">{pedido.nombre_cliente}</td>
                  <td className="admin-panel__money">${pedido.total}</td>
                  <td><span className={`admin-panel__badge admin-panel__badge--pago-${pedido.estado_pago || "sin_pago"}`} title={pedido.referencia_pago || undefined}>{etiquetaPago(pedido.estado_pago)}{pedido.ultimos4_pago ? ` · •••• ${pedido.ultimos4_pago}` : ""}</span></td>
                  <td><span className={`admin-panel__badge admin-panel__badge--${pedido.estado}`}>{ETIQUETAS_ESTADO[pedido.estado]}</span></td>
                  <td className="admin-panel__date">{new Date(pedido.fecha_pedido).toLocaleString()}</td>
                  <td>
                    <CambioEstado pedido={pedido} puede={puede} ocupado={ocupado === pedido.id} alCambiar={cambiarEstado} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
