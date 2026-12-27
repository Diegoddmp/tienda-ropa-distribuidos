import { useState } from 'react';
import { Link } from 'react-router-dom';
import { publicErrorMessage, readApiError } from '../../../shared/api/apiError';
import { cambiarEstadoPedido } from '../../orders/ordersApi';
import { agruparPorDia } from './grupos';
import { useRepartos } from './useRepartos';
import './Repartos.css';

// Compras pagadas que hay que alistar: qué prendas lleva cada una y qué día salen.
export default function AdminPreparacion() {
  const { panel, error, cargar } = useRepartos();
  const [ocupado, setOcupado] = useState(null);
  const [errorCambio, setErrorCambio] = useState('');

  const marcarPreparado = async (id) => {
    setOcupado(id);
    setErrorCambio('');
    try {
      const respuesta = await cambiarEstadoPedido(id, { estado: 'preparando', observacion: 'Preparado en la tienda' });
      if (!respuesta.ok) throw await readApiError(respuesta, 'No se pudo marcar el pedido.');
    } catch (err) {
      setErrorCambio(publicErrorMessage(err, 'No se pudo marcar el pedido.'));
    } finally {
      await cargar();
      setOcupado(null);
    }
  };

  const mensaje = errorCambio || error;
  const grupos = panel ? agruparPorDia(panel.por_preparar, panel.hoy) : [];
  return (
    <>
      {mensaje && <div className="admin-panel__notification admin-panel__notification--error" role="alert"><div className="admin-panel__notification-copy"><strong>{mensaje}</strong></div><button type="button" className="admin-catalogo__boton" onClick={() => { setErrorCambio(''); cargar(); }}>Reintentar</button></div>}
      {!panel && !error && <p role="status">Cargando pedidos…</p>}
      {panel && !grupos.length && (
        <section className="admin-panel__section"><p className="repartos-vacio">No hay pedidos por preparar. Las compras nuevas aparecen aquí al instante.{panel.por_despachar.length > 0 && <> Tienes {panel.por_despachar.length} ya preparados en <Link to="/admin/repartos">Repartos</Link>.</>}</p></section>
      )}
      {grupos.map(({ titulo, urgente, pedidos }) => (
        <section key={titulo} className="admin-panel__section" aria-label={titulo}>
          <div className="admin-panel__section-header">
            <div><h2 className="admin-panel__section-title">{titulo}</h2><p>{urgente ? 'Urgentes (exprés): prepáralos primero, salen hoy.' : 'Envío normal: déjalos listos, salen en la próxima jornada desde las 08:00.'}</p></div>
            <span className="admin-panel__count">{pedidos.length} {pedidos.length === 1 ? 'pedido' : 'pedidos'}</span>
          </div>
          <ul className="preparacion">
            {pedidos.map((p) => (
              <li key={p.id}>
                <div className="preparacion__pedido"><strong>Pedido #{p.id}</strong><span>{p.nombre_cliente}</span><span>{p.direccion ?? 'Sin dirección escrita'}</span></div>
                <ul aria-label={`Prendas del pedido #${p.id}`}>
                  {p.prendas.map((prenda, i) => <li key={i}><strong>{prenda.cantidad} ×</strong> {prenda.nombre} <span>{[prenda.talla && `Talla ${prenda.talla}`, prenda.color].filter(Boolean).join(' · ')}</span></li>)}
                </ul>
                <button type="button" className="admin-catalogo__boton admin-catalogo__boton--principal" disabled={ocupado !== null} onClick={() => marcarPreparado(p.id)}
                  aria-label={`Ya está preparado: pedido #${p.id}`}>{ocupado === p.id ? 'Guardando…' : 'Ya está preparado'}</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
