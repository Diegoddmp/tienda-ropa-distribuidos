import { Link, useOutletContext } from "react-router-dom";

export default function AdminResumen() {
  const { pedidos, inventario } = useOutletContext();
  const porPreparar = pedidos.filter((pedido) => pedido.estado === "pendiente").length;
  const porEnviar = pedidos.filter((pedido) => pedido.estado === "preparando").length;
  const variantesStockBajo = inventario.filter((item) => item.stock < 5).length;

  return (
    <section className="admin-panel__stats" aria-label="Resumen de la tienda">
      <Link to="/admin/preparacion" className="admin-panel__stat">
        <div className="admin-panel__stat-top"><span>Pedidos por preparar</span><span className="admin-panel__stat-icon" aria-hidden="true">
          <svg className="admin-panel__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M5 7h14l1 14H4L5 7Z" strokeLinejoin="round" /><path d="M8 8V6a4 4 0 0 1 8 0v2" /></svg>
        </span></div>
        <strong className="admin-panel__stat-value">{porPreparar}</strong><p>Compras pagadas que hay que alistar</p>
      </Link>
      <Link to="/admin/repartos" className="admin-panel__stat">
        <div className="admin-panel__stat-top"><span>Pedidos por enviar</span><span className="admin-panel__stat-icon admin-panel__stat-icon--amber" aria-hidden="true">
          <svg className="admin-panel__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" strokeLinecap="round" /></svg>
        </span></div>
        <strong className="admin-panel__stat-value">{porEnviar}</strong><p>Listos para salir con un repartidor</p>
      </Link>
      <Link to="/admin/stock" className="admin-panel__stat">
        <div className="admin-panel__stat-top"><span>Prendas por terminarse</span><span className="admin-panel__stat-icon admin-panel__stat-icon--rose" aria-hidden="true">
          <svg className="admin-panel__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m12 3 9 5v9l-9 5-9-5V8l9-5Z" strokeLinejoin="round" /><path d="m3 8 9 5 9-5M12 13v9M7.5 5.5l9 5" /></svg>
        </span></div>
        <strong className="admin-panel__stat-value">{variantesStockBajo}</strong><p>Menos de 5 unidades, incluidas agotadas</p>
      </Link>
    </section>
  );
}
