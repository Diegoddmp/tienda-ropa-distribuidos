// Ubicación actual del navegador, con mensajes para mostrar si falla.
export const obtenerUbicacion = () => new Promise((resolver, rechazar) => {
  if (!navigator.geolocation) { rechazar(new Error('Tu navegador no permite usar la ubicación. Toca el mapa.')); return; }
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolver({ lat: coords.latitude, lng: coords.longitude }),
    () => rechazar(new Error('No pudimos leer tu ubicación. Toca el mapa para marcar el lugar.')),
    { timeout: 10_000 },
  );
});
