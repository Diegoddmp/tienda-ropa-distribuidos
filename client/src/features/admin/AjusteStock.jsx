import { useState } from 'react';
import { publicErrorMessage, readApiError } from '../../shared/api/apiError';
import { ajustarStockVariante } from './inventarioApi';

const STOCK_MAXIMO = 2147483647;

// Edita las existencias de una variante. El movimiento queda registrado en el servidor.
export default function AjusteStock({ varianteId, stock, nombre, alGuardar }) {
  const [borrador, setBorrador] = useState(null); // null = muestra el stock real, también si cambia en vivo.
  const [guardando, setGuardando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const valor = borrador ?? String(stock);

  const guardar = async (event) => {
    event.preventDefault();
    const nuevo = Number(valor);
    if (!valor.trim() || !Number.isInteger(nuevo) || nuevo < 0 || nuevo > STOCK_MAXIMO) {
      setResultado({ error: true, mensaje: 'Ingresa un número entero desde 0.' });
      return;
    }
    setGuardando(true);
    setResultado(null);
    try {
      const respuesta = await ajustarStockVariante(varianteId, { stock: nuevo, motivo: 'Ajuste manual desde el panel de administración' });
      if (!respuesta.ok) throw await readApiError(respuesta, 'No se pudo ajustar el stock.');
      await alGuardar();
      setBorrador(null);
      setResultado({ error: false, mensaje: 'Guardado.' });
    } catch (error) {
      setResultado({ error: true, mensaje: publicErrorMessage(error, 'No se pudo ajustar el stock.') });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <form className="admin-panel__stock-form" onSubmit={guardar} noValidate aria-busy={guardando}>
      <div className="admin-panel__stock-controls">
        <input type="number" min="0" max={STOCK_MAXIMO} step="1" inputMode="numeric" value={valor} disabled={guardando}
          aria-label={`Nuevo stock de ${nombre}`} aria-invalid={Boolean(resultado?.error)}
          onChange={(event) => { setBorrador(event.target.value); setResultado(null); }} />
        <button type="submit" disabled={guardando || valor === String(stock)}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
      {resultado && <p className={`admin-panel__stock-feedback ${resultado.error ? 'is-error' : ''}`} role={resultado.error ? 'alert' : 'status'}>{resultado.mensaje}</p>}
    </form>
  );
}
