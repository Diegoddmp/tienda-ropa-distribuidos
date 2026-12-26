import { useEffect, useState } from 'react';

// Segundos desde que llegaron los datos (`desde`, de performance.now), contados en el navegador.
export function useTranscurrido(desde) {
  const [ahora, setAhora] = useState(() => performance.now());
  useEffect(() => {
    const reloj = setInterval(() => setAhora(performance.now()), 1000);
    return () => clearInterval(reloj);
  }, []);
  return Math.max(0, ahora - desde) / 1000;
}
