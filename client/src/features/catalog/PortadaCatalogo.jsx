import { useEffect } from 'react';
import { FOTOS_PORTADA, etiquetaPublico, portadaDe } from './publicos';

// Portada de la tienda: su foto y su texto cambian con el público elegido.
export default function PortadaCatalogo({ publico }) {
  const { foto, alt, titulo: [inicio, final], texto } = portadaDe(publico);

  // Descarga las otras fotos después de la primera, para que el cambio sea inmediato.
  useEffect(() => { FOTOS_PORTADA.forEach((src) => { new Image().src = src; }); }, []);

  return (
    <section className="fashion-intro" aria-labelledby="collection-title">
      <div className="fashion-intro-copy">
        <span className="fashion-eyebrow">{publico ? `Colección ${etiquetaPublico(publico)}` : 'La colección Lunaria'}</span>
        <h1 id="collection-title">{inicio} <em>{final}</em></h1>
        <p>{texto}</p>
        <a href="#catalogo" className="fashion-btn-primary">Explorar la colección <span aria-hidden="true">↓</span></a>
      </div>
      <div className="fashion-intro-photo">
        <img key={foto} src={foto} alt={alt} width="1536" height="1024" fetchPriority="high" />
      </div>
    </section>
  );
}
