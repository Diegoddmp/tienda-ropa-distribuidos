import { useEffect, useRef, useState } from 'react';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const SCRIPT_GOOGLE = 'https://accounts.google.com/gsi/client';
let cargaScript = null;

// Carga una sola vez la librería Google Identity Services.
function cargarGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve();
  cargaScript ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_GOOGLE;
    script.async = true;
    script.defer = true;
    script.onload = resolve;
    script.onerror = () => { cargaScript = null; reject(new Error('No se pudo cargar Google')); };
    document.head.appendChild(script);
  });
  return cargaScript;
}

// Botón «Continuar con Google» (OpenID Connect). Google entrega un ID token (credential)
// que se envía al backend; el backend lo verifica y responde con nuestro propio JWT.
export default function BotonGoogle({ onCredential, onError }) {
  const contenedor = useRef(null);
  const callbacks = useRef({ onCredential, onError });
  const [noDisponible, setNoDisponible] = useState(!CLIENT_ID);

  useEffect(() => {
    callbacks.current = { onCredential, onError };
  });

  useEffect(() => {
    if (!CLIENT_ID) return;
    let activo = true;
    cargarGoogle().then(() => {
      if (!activo || !contenedor.current) return;
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: ({ credential }) => callbacks.current.onCredential(credential),
        ux_mode: 'popup',
      });
      window.google.accounts.id.renderButton(contenedor.current, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        locale: 'es',
        width: Math.min(contenedor.current.offsetWidth || 360, 400),
      });
    }).catch(() => {
      if (!activo) return;
      setNoDisponible(true);
      callbacks.current.onError?.('No se pudo cargar el inicio de sesión con Google. Revisa tu conexión.');
    });
    return () => { activo = false; };
  }, []);

  if (noDisponible) {
    return <p className="auth-note">El inicio de sesión con Google no está disponible en este momento.</p>;
  }
  return <div ref={contenedor} className="auth-google" />;
}
