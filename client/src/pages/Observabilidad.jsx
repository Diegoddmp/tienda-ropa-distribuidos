import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../services/api';
import { readApiError, publicErrorMessage } from '../services/apiError';
import '../components/AdminPanel.css';
import './Observabilidad.css';

// Panel propio de observabilidad: todo sale de los logs JSON reales (Winston/Morgan)
// que lee el servicio interno /api/logs. No hay datos ficticios ni plataformas externas.

const RANGOS = [
  { id: '15m', etiqueta: '15 min', ms: 15 * 60_000 },
  { id: '1h', etiqueta: '1 hora', ms: 3_600_000 },
  { id: '6h', etiqueta: '6 horas', ms: 6 * 3_600_000 },
  { id: '24h', etiqueta: '24 horas', ms: 24 * 3_600_000 },
  { id: '7d', etiqueta: '7 días', ms: 7 * 24 * 3_600_000 },
];
const NIVELES = ['error', 'warn', 'info', 'http', 'debug'];
const TIPOS = ['http', 'error', 'business', 'security', 'transaction', 'application'];
const SERVICIOS = ['api-gateway', 'auth', 'catalog', 'sales'];
const REFRESCO_MS = 15_000;
const FILTROS_VACIOS = { servicio: '', nivel: '', tipo: '', evento: '', requestId: '', q: '' };

// Color por entidad (servicio), en orden fijo; validado contra la superficie de la tienda.
const COLOR_SERVICIO = { 'api-gateway': '#963660', auth: '#ae4e26', catalog: '#297568', sales: '#85631b', observability: '#7555a2' };
// Niveles: colores de estado reservados (crítico, advertencia) + neutros.
const COLOR_NIVEL = { error: '#a62b44', warn: '#956419', info: '#64428e', http: '#705775', debug: '#a387a0' };
const COLOR_OK = '#7555a2';
const COLOR_FALLA = '#a62b44';
const COLOR_ADVERTENCIA = '#956419';

const NOMBRE_EVENTO = {
  payment_approved: 'Pagos aprobados', payment_rejected: 'Pagos rechazados', payment_refunded: 'Reembolsos simulados',
  payment_replayed: 'Pagos repetidos (idempotencia)', order_created: 'Pedidos sin pago', order_status_updated: 'Cambios de estado',
  inventory_adjusted: 'Ajustes de inventario', inventory_initialized: 'Stock inicial', product_created: 'Productos creados',
  product_updated: 'Productos editados', product_disabled: 'Productos desactivados',
  login_succeeded: 'Inicios de sesión', login_failed: 'Inicios fallidos', google_login_succeeded: 'Inicios con Google',
  register_succeeded: 'Registros', access_denied: 'Accesos denegados', socket_unauthorized: 'Sockets rechazados',
};

// Fecha ISO de hace N días (fuera del componente: se llama solo desde eventos).
function haceDias(dias) {
  return new Date(Date.now() - dias * 86_400_000).toISOString();
}

function numero(n) {
  return n === null || n === undefined ? '—' : Number(n).toLocaleString('es-EC');
}

function ms(n) {
  return n === null || n === undefined ? '—' : `${Number(n).toLocaleString('es-EC', { maximumFractionDigits: 1 })} ms`;
}

function hora(iso, conFecha) {
  const d = new Date(iso);
  return conFecha
    ? d.toLocaleString('es-EC', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });
}

function useAncho() {
  const ref = useRef(null);
  const [ancho, setAncho] = useState(600);
  useLayoutEffect(() => {
    if (!ref.current) return undefined;
    const obs = new ResizeObserver(([e]) => setAncho(Math.max(240, Math.floor(e.contentRect.width))));
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, []);
  return [ref, ancho];
}

function escalaY(max) {
  if (max <= 4) return 4;
  const base = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * base >= max) return m * base;
  return max;
}

// Barras apiladas en el tiempo con tooltip por columna. Un solo eje (conteos).
function BarrasTiempo({ serie, series, titulo, conFecha }) {
  const [ref, ancho] = useAncho();
  const [activo, setActivo] = useState(null);
  const alto = 190;
  const m = { t: 12, r: 8, b: 26, l: 40 };
  const w = ancho - m.l - m.r;
  const h = alto - m.t - m.b;
  const max = escalaY(Math.max(1, ...serie.map((p) => series.reduce((s, x) => s + (p[x.clave] || 0), 0))));
  const paso = w / Math.max(1, serie.length);
  const anchoBarra = Math.max(2, Math.min(28, paso - 2));
  const y = (v) => m.t + h - (v / max) * h;
  const marcas = [0, max / 2, max];
  const cadaEtiqueta = Math.max(1, Math.ceil(serie.length / Math.floor(w / 70)));

  return (
    <div className="obs-chart" ref={ref}>
      <svg width={ancho} height={alto} role="img" aria-label={titulo} onMouseLeave={() => setActivo(null)}>
        {marcas.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={ancho - m.r} y1={y(v)} y2={y(v)} className="obs-grid" />
            <text x={m.l - 8} y={y(v) + 3} textAnchor="end" className="obs-axis">{numero(Math.round(v))}</text>
          </g>
        ))}
        {serie.map((p, i) => {
          const x = m.l + i * paso + (paso - anchoBarra) / 2;
          let base = 0;
          return (
            <g key={p.inicio}>
              {series.map((s, j) => {
                const v = p[s.clave] || 0;
                if (!v) return null;
                const y0 = y(base);
                base += v;
                const y1 = y(base);
                const esTope = series.slice(j + 1).every((r) => !(p[r.clave] || 0));
                const alturaSeg = Math.max(1, y0 - y1 - (esTope ? 0 : 2));
                return <rect key={s.clave} x={x} y={y1} width={anchoBarra} height={alturaSeg} rx={esTope ? Math.min(4, anchoBarra / 2) : 0} fill={s.color} opacity={activo === null || activo === i ? 1 : 0.45} />;
              })}
              {/* Zona de interacción más grande que la barra */}
              <rect x={m.l + i * paso} y={m.t} width={paso} height={h} fill="transparent" onMouseEnter={() => setActivo(i)} onFocus={() => setActivo(i)} tabIndex={-1}>
                <title>{`${hora(p.inicio, conFecha)} · ${series.map((s) => `${s.etiqueta}: ${p[s.clave] || 0}`).join(' · ')}`}</title>
              </rect>
              {i % cadaEtiqueta === 0 && <text x={m.l + i * paso + paso / 2} y={alto - 8} textAnchor="middle" className="obs-axis">{hora(p.inicio, conFecha)}</text>}
            </g>
          );
        })}
        <line x1={m.l} x2={ancho - m.r} y1={y(0)} y2={y(0)} className="obs-baseline" />
      </svg>
      {activo !== null && serie[activo] && (
        <div className="obs-tooltip" style={{ left: Math.min(ancho - 170, Math.max(0, m.l + activo * paso + paso / 2 - 80)) }}>
          <strong>{hora(serie[activo].inicio, true)}</strong>
          {series.map((s) => (
            <span key={s.clave}><i style={{ background: s.color }} />{s.etiqueta}<b>{numero(serie[activo][s.clave] || 0)}</b></span>
          ))}
        </div>
      )}
      <div className="obs-legend">
        {series.map((s) => <span key={s.clave}><i style={{ background: s.color }} />{s.etiqueta}</span>)}
      </div>
    </div>
  );
}

// Línea de latencia promedio con cruceta y tooltip.
function LineaLatencia({ serie, conFecha }) {
  const [ref, ancho] = useAncho();
  const [activo, setActivo] = useState(null);
  const alto = 170;
  const m = { t: 12, r: 12, b: 26, l: 52 };
  const w = ancho - m.l - m.r;
  const h = alto - m.t - m.b;
  const valores = serie.map((p) => p.latenciaPromedioMs);
  const max = escalaY(Math.max(1, ...valores.filter((v) => v !== null)));
  const x = (i) => m.l + (serie.length <= 1 ? w / 2 : (i / (serie.length - 1)) * w);
  const y = (v) => m.t + h - (v / max) * h;
  // Se corta la línea en los intervalos sin solicitudes (no se inventan valores).
  const tramos = [];
  let actual = [];
  serie.forEach((p, i) => {
    if (p.latenciaPromedioMs === null) { if (actual.length) tramos.push(actual); actual = []; return; }
    actual.push(`${x(i)},${y(p.latenciaPromedioMs)}`);
  });
  if (actual.length) tramos.push(actual);
  const cadaEtiqueta = Math.max(1, Math.ceil(serie.length / Math.floor(w / 70)));

  const mover = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - rect.left - m.l) / Math.max(1, w)) * (serie.length - 1));
    setActivo(Math.min(serie.length - 1, Math.max(0, i)));
  };

  return (
    <div className="obs-chart" ref={ref}>
      <svg width={ancho} height={alto} role="img" aria-label="Latencia promedio de solicitudes en el Gateway" onMouseMove={mover} onMouseLeave={() => setActivo(null)}>
        {[0, max / 2, max].map((v) => (
          <g key={v}>
            <line x1={m.l} x2={ancho - m.r} y1={y(v)} y2={y(v)} className="obs-grid" />
            <text x={m.l - 8} y={y(v) + 3} textAnchor="end" className="obs-axis">{`${Math.round(v)} ms`}</text>
          </g>
        ))}
        {serie.map((p, i) => i % cadaEtiqueta === 0 && <text key={p.inicio} x={x(i)} y={alto - 8} textAnchor="middle" className="obs-axis">{hora(p.inicio, conFecha)}</text>)}
        <line x1={m.l} x2={ancho - m.r} y1={y(0)} y2={y(0)} className="obs-baseline" />
        {tramos.map((t, i) => (t.length === 1
          ? <circle key={i} cx={t[0].split(',')[0]} cy={t[0].split(',')[1]} r="3" fill={COLOR_OK} />
          : <polyline key={i} points={t.join(' ')} fill="none" stroke={COLOR_OK} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />))}
        {activo !== null && (
          <g>
            <line x1={x(activo)} x2={x(activo)} y1={m.t} y2={m.t + h} className="obs-crosshair" />
            {valores[activo] !== null && <circle cx={x(activo)} cy={y(valores[activo])} r="4.5" fill={COLOR_OK} stroke="var(--fashion-paper)" strokeWidth="2" />}
          </g>
        )}
      </svg>
      {activo !== null && serie[activo] && (
        <div className="obs-tooltip" style={{ left: Math.min(ancho - 170, Math.max(0, x(activo) - 80)) }}>
          <strong>{hora(serie[activo].inicio, true)}</strong>
          <span><i style={{ background: COLOR_OK }} />Promedio<b>{valores[activo] === null ? 'sin solicitudes' : ms(valores[activo])}</b></span>
          <span>Solicitudes<b>{numero(serie[activo].solicitudes)}</b></span>
        </div>
      )}
    </div>
  );
}

// Barras horizontales con etiqueta y valor visibles (identidad nunca solo por color).
function BarrasHorizontales({ items, titulo }) {
  const max = Math.max(1, ...items.map((i) => i.total));
  return (
    <ul className="obs-hbars" aria-label={titulo}>
      {items.map((item) => (
        <li key={item.nombre} title={`${item.nombre}: ${item.total}`}>
          <span className="obs-hbars__label">{item.etiqueta || item.nombre}</span>
          <span className="obs-hbars__track">
            <span className="obs-hbars__bar" style={{ width: `${(item.total / max) * 100}%`, background: item.color }} />
          </span>
          <span className="obs-hbars__value">{numero(item.total)}</span>
        </li>
      ))}
    </ul>
  );
}

function Tarjeta({ titulo, valor, detalle, tono }) {
  return (
    <article className={`admin-panel__stat obs-kpi ${tono ? `obs-kpi--${tono}` : ''}`}>
      <div className="admin-panel__stat-top"><span>{titulo}</span></div>
      <strong className="admin-panel__stat-value">{valor}</strong>
      <p>{detalle}</p>
    </article>
  );
}

export default function Observabilidad() {
  const [rango, setRango] = useState('24h');
  const [personalizado, setPersonalizado] = useState({ desde: '', hasta: '' });
  const [borrador, setBorrador] = useState(FILTROS_VACIOS);
  const [filtros, setFiltros] = useState(FILTROS_VACIOS);
  const [pagina, setPagina] = useState(1);
  const [resumen, setResumen] = useState(null);
  const [logs, setLogs] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [auto, setAuto] = useState(true);
  const [actualizado, setActualizado] = useState(null);
  const [correlacion, setCorrelacion] = useState(null); // { requestId, registros, cargando, error }
  const enCursoRef = useRef(false);
  const secuenciaRef = useRef(0);

  const parametros = useCallback(() => {
    const p = new URLSearchParams();
    if (rango === 'custom') {
      if (personalizado.desde) p.set('desde', new Date(personalizado.desde).toISOString());
      if (personalizado.hasta) p.set('hasta', new Date(personalizado.hasta).toISOString());
    } else {
      const r = RANGOS.find((x) => x.id === rango);
      p.set('desde', new Date(Date.now() - r.ms).toISOString());
      p.set('hasta', new Date().toISOString());
    }
    for (const [k, v] of Object.entries(filtros)) if (v.trim()) p.set(k, v.trim());
    return p;
  }, [rango, personalizado, filtros]);

  const cargar = useCallback(async ({ silencioso = false } = {}) => {
    if (enCursoRef.current && silencioso) return;
    enCursoRef.current = true;
    const secuencia = ++secuenciaRef.current;
    if (!silencioso) setCargando(true);
    try {
      const base = parametros();
      const qResumen = new URLSearchParams(base);
      ['nivel', 'tipo', 'evento'].forEach((k) => qResumen.delete(k));
      const qLogs = new URLSearchParams(base);
      qLogs.set('pagina', String(pagina));
      qLogs.set('limite', '25');
      const [rResumen, rLogs] = await Promise.all([
        apiFetch(`/api/logs/resumen?${qResumen}`),
        apiFetch(`/api/logs?${qLogs}`),
      ]);
      if (!rResumen.ok) throw await readApiError(rResumen, 'No se pudo consultar el resumen de logs.');
      if (!rLogs.ok) throw await readApiError(rLogs, 'No se pudieron consultar los registros.');
      const [datosResumen, datosLogs] = await Promise.all([rResumen.json(), rLogs.json()]);
      if (secuencia !== secuenciaRef.current) return;
      setResumen(datosResumen);
      setLogs(datosLogs);
      setError('');
      setActualizado(new Date());
    } catch (err) {
      if (secuencia !== secuenciaRef.current) return;
      setError(publicErrorMessage(err, 'El servicio de observabilidad no respondió. Se muestran los últimos datos recibidos.'));
    } finally {
      if (secuencia === secuenciaRef.current) setCargando(false);
      enCursoRef.current = false;
    }
  }, [parametros, pagina]);

  useEffect(() => {
    Promise.resolve().then(() => cargar());
  }, [cargar]);

  // Actualización periódica controlada: solo con la pestaña visible y sin solapar consultas.
  useEffect(() => {
    if (!auto) return undefined;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') cargar({ silencioso: true });
    }, REFRESCO_MS);
    return () => clearInterval(id);
  }, [auto, cargar]);

  const aplicar = (e) => {
    e.preventDefault();
    setPagina(1);
    setFiltros({ ...borrador });
  };

  const limpiar = () => {
    setBorrador(FILTROS_VACIOS);
    setFiltros(FILTROS_VACIOS);
    setPagina(1);
  };

  const abrirCorrelacion = async (requestId) => {
    setCorrelacion({ requestId, registros: [], cargando: true, error: '' });
    try {
      const p = new URLSearchParams({ requestId, limite: '200', desde: haceDias(14) });
      const r = await apiFetch(`/api/logs?${p}`);
      if (!r.ok) throw await readApiError(r, 'No se pudo consultar el Request ID.');
      const datos = await r.json();
      const registros = [...datos.registros].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
      setCorrelacion({ requestId, registros, cargando: false, error: '' });
    } catch (err) {
      setCorrelacion({ requestId, registros: [], cargando: false, error: publicErrorMessage(err, 'No se pudo consultar el Request ID.') });
    }
  };

  const conFecha = rango === '7d' || rango === 'custom';
  const t = resumen?.totales;
  const negocio = new Map((resumen?.negocio || []).map((e) => [e.nombre, e.total]));
  const sinDatos = resumen && t.registros === 0;

  return (
    <div className="admin-panel obs">
      <header className="admin-panel__header">
        <div>
          <p className="admin-panel__eyebrow"><Link to="/">← LUNARIA</Link> / ADMINISTRACIÓN / OBSERVABILIDAD</p>
          <h1 className="admin-panel__title">Observabilidad</h1>
          <p className="admin-panel__subtitle">Indicadores calculados con los logs reales de Gateway, Auth, Catalog y Sales.</p>
          <nav className="admin-panel__tabs" aria-label="Secciones de administración">
            <Link to="/admin">Pedidos e inventario</Link>
            <Link to="/admin/catalogo">Categorías y productos</Link>
            <Link to="/admin/observabilidad" aria-current="page">Observabilidad</Link>
          </nav>
        </div>
        <div className="obs-refresh">
          <label className="obs-switch">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            <span>Actualizar cada 15 s</span>
          </label>
          <button type="button" className="obs-btn" onClick={() => cargar()} disabled={cargando}>{cargando ? 'Consultando…' : 'Actualizar ahora'}</button>
          <small role="status">{actualizado ? `Última lectura: ${actualizado.toLocaleTimeString('es-EC')}` : 'Sin lecturas aún'}</small>
        </div>
      </header>

      {/* Filtros en una sola fila sobre los gráficos */}
      <form className="obs-filters" onSubmit={aplicar} aria-label="Filtros de logs">
        <div className="obs-ranges" role="group" aria-label="Rango de tiempo">
          {RANGOS.map((r) => (
            <button key={r.id} type="button" aria-pressed={rango === r.id} onClick={() => { setRango(r.id); setPagina(1); }}>{r.etiqueta}</button>
          ))}
          <button type="button" aria-pressed={rango === 'custom'} onClick={() => setRango('custom')}>Personalizado</button>
        </div>
        {rango === 'custom' && (
          <div className="obs-custom">
            <label>Desde<input type="datetime-local" value={personalizado.desde} onChange={(e) => setPersonalizado((p) => ({ ...p, desde: e.target.value }))} /></label>
            <label>Hasta<input type="datetime-local" value={personalizado.hasta} onChange={(e) => setPersonalizado((p) => ({ ...p, hasta: e.target.value }))} /></label>
          </div>
        )}
        <div className="obs-fields">
          <label>Servicio
            <select value={borrador.servicio} onChange={(e) => setBorrador((b) => ({ ...b, servicio: e.target.value }))}>
              <option value="">Todos</option>
              {SERVICIOS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label>Nivel
            <select value={borrador.nivel} onChange={(e) => setBorrador((b) => ({ ...b, nivel: e.target.value }))}>
              <option value="">Todos</option>
              {NIVELES.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label>Tipo
            <select value={borrador.tipo} onChange={(e) => setBorrador((b) => ({ ...b, tipo: e.target.value }))}>
              <option value="">Todos</option>
              {TIPOS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label>Evento<input value={borrador.evento} placeholder="payment_approved" maxLength={80} onChange={(e) => setBorrador((b) => ({ ...b, evento: e.target.value }))} /></label>
          <label>Request ID<input value={borrador.requestId} placeholder="uuid" maxLength={128} onChange={(e) => setBorrador((b) => ({ ...b, requestId: e.target.value }))} /></label>
          <label className="obs-fields__search">Buscar<input type="search" value={borrador.q} placeholder="mensaje, ruta o evento" maxLength={100} onChange={(e) => setBorrador((b) => ({ ...b, q: e.target.value }))} /></label>
          <div className="obs-fields__actions">
            <button type="submit" className="obs-btn obs-btn--primary">Aplicar</button>
            <button type="button" className="obs-btn" onClick={limpiar}>Limpiar</button>
          </div>
        </div>
      </form>

      {error && <div className="admin-panel__notification admin-panel__notification--error" role="alert"><div className="admin-panel__notification-copy"><strong>{error}</strong></div><button type="button" className="admin-panel__dismiss" onClick={() => cargar()}>Reintentar</button></div>}

      {!resumen && cargando && <div className="obs-skeleton" role="status">Leyendo los archivos de logs…</div>}

      {resumen && (
        <>
          <section className="obs-kpis" aria-label="Indicadores del periodo">
            <Tarjeta titulo="Solicitudes" valor={numero(t.solicitudes)} detalle="Externas, contadas en el Gateway (sin salud ni Socket.IO)" />
            <Tarjeta titulo="Respuestas fallidas" valor={numero(t.respuestasFallidas)} detalle={`${t.tasaFallos}% de las solicitudes · 4xx ${numero(resumen.estadosHttp['4xx'])} · 5xx ${numero(resumen.estadosHttp['5xx'])}`} tono={t.respuestasFallidas ? 'alerta' : undefined} />
            <Tarjeta titulo="Errores" valor={numero(t.errores)} detalle="Registros nivel error (fallos técnicos)" tono={t.errores ? 'critico' : undefined} />
            <Tarjeta titulo="Advertencias" valor={numero(t.advertencias)} detalle="Registros nivel warn (rechazos controlados)" />
            <Tarjeta titulo="Latencia p95" valor={ms(resumen.latencia.p95Ms)} detalle={`Promedio ${ms(resumen.latencia.promedioMs)} · máx. ${ms(resumen.latencia.maximaMs)}`} />
            <Tarjeta titulo="Pagos simulados" valor={numero((negocio.get('payment_approved') || 0) + (negocio.get('payment_rejected') || 0))} detalle={`${numero(negocio.get('payment_approved') || 0)} aprobados · ${numero(negocio.get('payment_rejected') || 0)} rechazados`} />
          </section>

          {sinDatos ? (
            <div className="admin-panel__section obs-empty"><strong>No hay registros en este periodo.</strong><span>Amplía el rango de tiempo o quita filtros. Los logs se generan al usar la tienda.</span></div>
          ) : (
            <div className="obs-grid-charts">
              <section className="admin-panel__section obs-card obs-card--wide">
                <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title">Solicitudes en el tiempo</h2><p>Intervalos de {Math.round(resumen.rango.intervaloMs / 60_000)} min · Gateway</p></div></div>
                <BarrasTiempo serie={resumen.serie.map((p) => ({ ...p, exitosas: p.solicitudes - p.fallidas }))} conFecha={conFecha} titulo="Solicitudes exitosas y fallidas por intervalo"
                  series={[{ clave: 'exitosas', etiqueta: 'Exitosas (<400)', color: COLOR_OK }, { clave: 'fallidas', etiqueta: 'Fallidas (≥400)', color: COLOR_FALLA }]} />
              </section>
              <section className="admin-panel__section obs-card">
                <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title">Errores y advertencias</h2><p>Todos los servicios</p></div></div>
                <BarrasTiempo serie={resumen.serie} conFecha={conFecha} titulo="Errores y advertencias por intervalo"
                  series={[{ clave: 'advertencias', etiqueta: 'Advertencias', color: COLOR_ADVERTENCIA }, { clave: 'errores', etiqueta: 'Errores', color: COLOR_FALLA }]} />
              </section>
              <section className="admin-panel__section obs-card">
                <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title">Tiempo de respuesta</h2><p>Promedio por intervalo · p50 {ms(resumen.latencia.p50Ms)}</p></div></div>
                <LineaLatencia serie={resumen.serie} conFecha={conFecha} />
              </section>
              <section className="admin-panel__section obs-card">
                <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title">Registros por nivel</h2></div></div>
                <BarrasHorizontales titulo="Registros por nivel" items={NIVELES.map((n) => ({ nombre: n, total: resumen.porNivel[n] || 0, color: COLOR_NIVEL[n] }))} />
              </section>
              <section className="admin-panel__section obs-card">
                <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title">Registros por servicio</h2></div></div>
                <BarrasHorizontales titulo="Registros por servicio" items={resumen.porServicio.map((s) => ({ nombre: s.servicio, etiqueta: `${s.servicio} · ${s.errores} err`, total: s.registros, color: COLOR_SERVICIO[s.servicio] || '#705775' }))} />
                <div className="obs-sources" aria-label="Estado de las fuentes de logs">
                  {resumen.fuentes.map((f) => (
                    <span key={f.servicio} className={f.disponible ? 'is-ok' : 'is-down'} title={f.ultimoRegistro ? `Último registro: ${new Date(f.ultimoRegistro).toLocaleString()}` : 'Sin registros'}>
                      {f.disponible ? '●' : '○'} {f.servicio} · {f.archivos} arch.
                    </span>
                  ))}
                </div>
              </section>
              <section className="admin-panel__section obs-card">
                <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title">Eventos de negocio y seguridad</h2></div></div>
                <BarrasHorizontales titulo="Eventos de negocio y seguridad" items={[...resumen.negocio, ...resumen.seguridad].slice(0, 10).map((e) => ({ nombre: e.nombre, etiqueta: NOMBRE_EVENTO[e.nombre] || e.nombre, total: e.total, color: /rejected|failed|denied|unauthorized/.test(e.nombre) ? COLOR_FALLA : '#417b68' }))} />
                {!resumen.negocio.length && !resumen.seguridad.length && <p className="obs-muted">Sin eventos en el periodo.</p>}
              </section>
              <section className="admin-panel__section obs-card obs-card--wide">
                <div className="admin-panel__section-header"><div><h2 className="admin-panel__section-title">Rutas más solicitadas</h2><p>Gateway · tabla de datos</p></div></div>
                <div className="admin-panel__table-scroll" role="region" tabIndex={0} aria-label="Rutas más solicitadas">
                  <table className="admin-panel__table obs-table-small">
                    <thead><tr><th scope="col">Ruta</th><th scope="col">Solicitudes</th><th scope="col">Fallidas</th><th scope="col">Promedio</th></tr></thead>
                    <tbody>
                      {resumen.rutas.length === 0 && <tr><td colSpan={4} className="obs-muted">Sin solicitudes externas en el periodo.</td></tr>}
                      {resumen.rutas.map((r) => (
                        <tr key={r.ruta}><td className="obs-mono">{r.ruta}</td><td>{numero(r.total)}</td><td>{r.fallidas ? <span className="obs-level obs-level--error">{numero(r.fallidas)}</span> : 0}</td><td>{ms(r.promedioMs)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          <section className="admin-panel__section" aria-labelledby="obs-logs-title">
            <div className="admin-panel__section-header">
              <div><h2 id="obs-logs-title" className="admin-panel__section-title">Registros</h2><p>Más recientes primero. Pulsa un Request ID para ver la petición completa entre servicios.</p></div>
              <span className="admin-panel__count">{numero(logs?.total || 0)} registros</span>
            </div>
            <div className="admin-panel__table-scroll" role="region" tabIndex={0} aria-label="Tabla de registros">
              <table className="admin-panel__table obs-table">
                <thead><tr><th scope="col">Fecha</th><th scope="col">Servicio</th><th scope="col">Nivel</th><th scope="col">Tipo</th><th scope="col">Evento</th><th scope="col">Mensaje</th><th scope="col">HTTP</th><th scope="col">Duración</th><th scope="col">Request ID</th></tr></thead>
                <tbody>
                  {logs?.registros.length === 0 && <tr><td colSpan={9} className="admin-panel__empty"><strong>Sin registros para estos filtros</strong><span>Prueba con otro rango o limpia los filtros.</span></td></tr>}
                  {logs?.registros.map((r, i) => (
                    <tr key={`${r.timestamp}-${r.service}-${i}`}>
                      <td className="admin-panel__date">{new Date(r.timestamp).toLocaleString()}</td>
                      <td><span className="obs-service"><i style={{ background: COLOR_SERVICIO[r.service] || '#705775' }} />{r.service}</span></td>
                      <td><span className={`obs-level obs-level--${r.level}`}>{r.level}</span></td>
                      <td>{r.type}</td>
                      <td className="obs-mono">{r.event}</td>
                      <td className="obs-message">{r.message}{r.path ? <small className="obs-mono">{r.method} {r.path}</small> : null}</td>
                      <td>{r.status ?? '—'}</td>
                      <td>{r.durationMs !== undefined ? ms(r.durationMs) : '—'}</td>
                      <td>{r.requestId ? <button type="button" className="obs-rid" onClick={() => abrirCorrelacion(r.requestId)} title={r.requestId}>{r.requestId.slice(0, 8)}…</button> : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {logs && logs.paginas > 1 && (
              <nav className="obs-pagination" aria-label="Paginación de registros">
                <button type="button" className="obs-btn" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>← Anterior</button>
                <span>Página {logs.pagina} de {logs.paginas}</span>
                <button type="button" className="obs-btn" disabled={pagina >= logs.paginas} onClick={() => setPagina((p) => p + 1)}>Siguiente →</button>
              </nav>
            )}
          </section>
        </>
      )}

      {correlacion && (
        <div className="obs-drawer" role="dialog" aria-modal="true" aria-labelledby="obs-drawer-title" onKeyDown={(e) => e.key === 'Escape' && setCorrelacion(null)}>
          <div className="obs-drawer__panel">
            <header>
              <div><span className="admin-panel__eyebrow">Correlación por Request ID</span><h2 id="obs-drawer-title" className="obs-mono">{correlacion.requestId}</h2></div>
              <button type="button" className="admin-panel__dismiss" onClick={() => setCorrelacion(null)} autoFocus>Cerrar <span aria-hidden="true">×</span></button>
            </header>
            {correlacion.cargando && <p role="status">Buscando registros relacionados…</p>}
            {correlacion.error && <p role="alert" className="obs-error">{correlacion.error}</p>}
            {!correlacion.cargando && !correlacion.error && (
              <>
                <p className="obs-muted">{correlacion.registros.length} registros en {new Set(correlacion.registros.map((r) => r.service)).size} servicios.</p>
                <ol className="obs-timeline">
                  {correlacion.registros.map((r, i) => {
                    const inicio = Date.parse(correlacion.registros[0].timestamp);
                    return (
                      <li key={i}>
                        <span className="obs-timeline__dot" style={{ background: COLOR_SERVICIO[r.service] || '#705775' }} />
                        <div>
                          <p><strong>{r.service}</strong> <span className={`obs-level obs-level--${r.level}`}>{r.level}</span> <span className="obs-muted">+{Date.parse(r.timestamp) - inicio} ms</span></p>
                          <p className="obs-mono">{r.event}{r.path ? ` · ${r.method} ${r.path}` : ''}{r.status ? ` · ${r.status}` : ''}{r.durationMs !== undefined ? ` · ${ms(r.durationMs)}` : ''}</p>
                          <p>{r.message}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
          </div>
        </div>
      )}
      <p className="admin-panel__footer">Fuente: archivos JSON de Winston/Morgan (rotación diaria, 14 días). No son métricas de CPU/memoria ni trazas distribuidas completas.</p>
    </div>
  );
}
