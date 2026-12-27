import { useState } from 'react';

// Foto pequeña de la prenda en la bolsa. Si no hay foto o no carga, muestra el ícono de la bolsa.
// Es decorativa: el nombre de la prenda está escrito al lado.
export default function MiniaturaPrenda({ src }) {
  const [fallida, setFallida] = useState(null);
  const url = typeof src === 'string' ? src.trim() : '';

  return (
    <div className="fashion-cart-thumb" aria-hidden="true">
      {url && fallida !== url
        ? <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFallida(url)} />
        : <svg width="22" height="25" viewBox="0 0 24 26" fill="none"><path d="M4 8h16l1 16H3L4 8Z" stroke="currentColor" strokeWidth="1.3"/><path d="M8 10V6a4 4 0 0 1 8 0v4" stroke="currentColor" strokeWidth="1.3"/></svg>}
    </div>
  );
}
