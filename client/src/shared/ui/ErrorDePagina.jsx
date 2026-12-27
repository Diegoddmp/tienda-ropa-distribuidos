// Último recurso: si algo de la página falla, se muestra un aviso con «Recargar» en vez de una página en blanco.
import { Component } from 'react';
import { esArchivoViejo } from './cargaDiferida';

export default class ErrorDePagina extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error('La página falló:', error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const version = esArchivoViejo(error);
    return (
      <div role="alert" style={{ maxWidth: 460, margin: '15vh auto', padding: 24, textAlign: 'center', fontFamily: 'system-ui, sans-serif', color: '#333' }}>
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>{version ? 'Hay una versión nueva de la tienda' : 'Algo salió mal al mostrar esta página'}</h1>
        <p style={{ color: '#666', lineHeight: 1.5 }}>{version ? 'Recarga para seguir con la versión actualizada.' : 'Tus datos están a salvo. Recarga la página para intentarlo de nuevo.'}</p>
        <button type="button" onClick={() => window.location.reload()}
          style={{ marginTop: 16, padding: '10px 22px', border: 0, borderRadius: 999, background: '#9d2951', color: '#fff', fontSize: 15, cursor: 'pointer' }}>
          Recargar
        </button>
      </div>
    );
  }
}
