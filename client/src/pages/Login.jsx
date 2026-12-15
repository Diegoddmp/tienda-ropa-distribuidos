import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import BotonGoogle from '../auth/BotonGoogle';
import { publicErrorMessage } from '../services/apiError';
import { destinoSeguro } from '../auth/sesion';
import './Auth.css';

export default function Login() {
  const { usuario, iniciarSesion, iniciarConGoogle, avisoSesion } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const destino = destinoSeguro(location.state);
  const [correo, setCorreo] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  if (usuario) return <Navigate to={destino} replace />;

  const entrar = async (accion, mensaje) => {
    setError('');
    setEnviando(true);
    try {
      await accion();
      navigate(destino, { replace: true });
    } catch (err) {
      setError(publicErrorMessage(err, mensaje));
    } finally {
      setEnviando(false);
    }
  };

  const enviar = (event) => {
    event.preventDefault();
    if (!correo.trim() || !password) {
      setError('Ingresa tu correo y tu contraseña.');
      return;
    }
    entrar(() => iniciarSesion(correo.trim(), password), 'No se pudo iniciar sesión. Intenta nuevamente.');
  };

  return (
    <section className="auth-page" aria-labelledby="login-title">
      <div className="auth-card">
        <span className="fashion-eyebrow">Bienvenida a Lunaria</span>
        <h1 id="login-title">Inicia sesión.</h1>
        <p className="auth-intro">Entra para comprar, ver tus pedidos y seguir tus envíos.</p>

        {avisoSesion && !error && <div className="fashion-feedback auth-info" role="status">{avisoSesion}</div>}
        {error && <div className="fashion-feedback fashion-feedback-error" role="alert">{error}</div>}

        <BotonGoogle
          onCredential={(credential) => entrar(() => iniciarConGoogle(credential), 'No se pudo iniciar sesión con Google.')}
          onError={setError}
        />
        <div className="auth-separator"><span>o con tu correo</span></div>

        <form onSubmit={enviar} noValidate aria-busy={enviando} className="auth-form">
          <label htmlFor="login-correo" className="fashion-field-label">Correo</label>
          <input id="login-correo" className="fashion-field" type="email" autoComplete="email" value={correo} onChange={(e) => setCorreo(e.target.value)} maxLength={180} required />

          <label htmlFor="login-password" className="fashion-field-label">Contraseña</label>
          <input id="login-password" className="fashion-field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={128} required />

          <button type="submit" className="fashion-btn-primary auth-submit" disabled={enviando}>
            {enviando ? 'Entrando…' : 'Iniciar sesión'} <span aria-hidden="true">↗</span>
          </button>
        </form>

        <p className="auth-switch">¿No tienes cuenta? <Link to="/registro" state={location.state}>Crea una aquí</Link></p>
      </div>
    </section>
  );
}
