import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import BotonGoogle from '../auth/BotonGoogle';
import { publicErrorMessage } from '../services/apiError';
import { destinoSeguro } from '../auth/sesion';
import './Auth.css';

// Las mismas reglas que valida el backend, para avisar antes de enviar.
function validar({ nombre, correo, password, confirmar }) {
  if (!nombre.trim()) return 'Ingresa tu nombre.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo.trim())) return 'Ingresa un correo válido.';
  if (password.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
  if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(password) || !/\d/.test(password)) return 'La contraseña debe incluir letras y números.';
  if (new TextEncoder().encode(password).length > 72) return 'La contraseña es demasiado larga.';
  if (password !== confirmar) return 'Las contraseñas no coinciden.';
  return '';
}

export default function Registro() {
  const { usuario, registrarse, iniciarConGoogle } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const destino = destinoSeguro(location.state);
  const [datos, setDatos] = useState({ nombre: '', apellido: '', correo: '', password: '', confirmar: '' });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  if (usuario) return <Navigate to={destino} replace />;

  const cambiar = (campo) => (event) => setDatos((previos) => ({ ...previos, [campo]: event.target.value }));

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
    const problema = validar(datos);
    if (problema) {
      setError(problema);
      return;
    }
    entrar(() => registrarse({
      nombre: datos.nombre.trim(),
      apellido: datos.apellido.trim(),
      correo: datos.correo.trim(),
      password: datos.password,
    }), 'No se pudo crear la cuenta. Intenta nuevamente.');
  };

  return (
    <section className="auth-page" aria-labelledby="registro-title">
      <div className="auth-card">
        <span className="fashion-eyebrow">Tu cuenta Lunaria</span>
        <h1 id="registro-title">Crea tu cuenta.</h1>
        <p className="auth-intro">Compra más rápido y sigue tus pedidos en tiempo real.</p>

        {error && <div className="fashion-feedback fashion-feedback-error" role="alert">{error}</div>}

        <BotonGoogle
          onCredential={(credential) => entrar(() => iniciarConGoogle(credential), 'No se pudo continuar con Google.')}
          onError={setError}
        />
        <div className="auth-separator"><span>o con tu correo</span></div>

        <form onSubmit={enviar} noValidate aria-busy={enviando} className="auth-form">
          <div className="auth-row">
            <div>
              <label htmlFor="reg-nombre" className="fashion-field-label">Nombre <span aria-hidden="true">*</span></label>
              <input id="reg-nombre" className="fashion-field" autoComplete="given-name" value={datos.nombre} onChange={cambiar('nombre')} maxLength={100} required />
            </div>
            <div>
              <label htmlFor="reg-apellido" className="fashion-field-label">Apellido</label>
              <input id="reg-apellido" className="fashion-field" autoComplete="family-name" value={datos.apellido} onChange={cambiar('apellido')} maxLength={100} />
            </div>
          </div>

          <label htmlFor="reg-correo" className="fashion-field-label">Correo <span aria-hidden="true">*</span></label>
          <input id="reg-correo" className="fashion-field" type="email" autoComplete="email" value={datos.correo} onChange={cambiar('correo')} maxLength={180} required />

          <label htmlFor="reg-password" className="fashion-field-label">Contraseña <span aria-hidden="true">*</span></label>
          <input id="reg-password" className="fashion-field" type="password" autoComplete="new-password" aria-describedby="reg-password-ayuda" value={datos.password} onChange={cambiar('password')} maxLength={128} required />
          <p id="reg-password-ayuda" className="auth-hint">Mínimo 8 caracteres, con letras y números.</p>

          <label htmlFor="reg-confirmar" className="fashion-field-label">Repite la contraseña <span aria-hidden="true">*</span></label>
          <input id="reg-confirmar" className="fashion-field" type="password" autoComplete="new-password" value={datos.confirmar} onChange={cambiar('confirmar')} maxLength={128} required />

          <button type="submit" className="fashion-btn-primary auth-submit" disabled={enviando}>
            {enviando ? 'Creando cuenta…' : 'Crear cuenta'} <span aria-hidden="true">↗</span>
          </button>
        </form>

        <p className="auth-switch">¿Ya tienes cuenta? <Link to="/login" state={location.state}>Inicia sesión</Link></p>
      </div>
    </section>
  );
}
