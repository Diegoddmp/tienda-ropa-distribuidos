import { useEffect, useState } from 'react';

// true mientras el elemento está en pantalla y la pestaña está al frente: así «Visto» dice la verdad.
export function useVisible(referencia) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let enPantalla = false;
    const actualizar = () => setVisible(enPantalla && document.visibilityState === 'visible');
    const observador = new IntersectionObserver(([entrada]) => { enPantalla = entrada.isIntersecting; actualizar(); }, { threshold: 0.3 });
    observador.observe(referencia.current);
    document.addEventListener('visibilitychange', actualizar);
    return () => { observador.disconnect(); document.removeEventListener('visibilitychange', actualizar); };
  }, [referencia]);
  return visible;
}
