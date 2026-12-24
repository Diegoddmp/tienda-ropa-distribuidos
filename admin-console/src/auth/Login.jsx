import { useState } from 'react';
import { cerrarSesionRemota, solicitarLogin } from './authApi';
import { ROL_ADMIN } from './sesion';
import { publicErrorMessage, readApiError } from '../shared/api/apiError';

// Acceso a la consola: solo cuentas con rol administrador. Si un cliente inicia sesión,
// su token se revoca de inmediato y no se guarda.
export default function Login({ onIngresar, aviso }) {
  const [correo, setCorreo] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  const ingresar = async (evento) => {
    evento.preventDefault();
    setEnviando(true);
    setError('');
    try {
      const respuesta = await solicitarLogin({ correo: correo.trim(), password });
      if (!respuesta.ok) throw await readApiError(respuesta, 'No se pudo iniciar sesión.');
      const { token, usuario } = await respuesta.json();
      if (usuario?.rol !== ROL_ADMIN) {
        cerrarSesionRemota(token).catch(() => {});
        setError('Esta consola es solo para administradores.');
        return;
      }
      onIngresar({ token, usuario });
    } catch (err) {
      setError(publicErrorMessage(err, 'No se pudo conectar con el servicio de autenticación.'));
    } finally {
      setEnviando(false);
      setPassword('');
    }
  };

  return (
    <main className="consola-login">
      <form className="consola-login__card" onSubmit={ingresar}>
        <p className="consola-login__eyebrow">Lunaria · Administración</p>
        <h1>Consola de logs</h1>
        <p className="consola-login__ayuda">Acceso exclusivo para administradores. La tienda no muestra esta información.</p>
        {(error || aviso) && <p className="consola-login__error" role="alert">{error || aviso}</p>}
        <label>
          Correo
          <input type="email" autoComplete="username" value={correo} onChange={(e) => setCorreo(e.target.value)} required />
        </label>
        <label>
          Contraseña
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        <button type="submit" disabled={enviando}>{enviando ? 'Verificando…' : 'Ingresar'}</button>
      </form>
    </main>
  );
}
