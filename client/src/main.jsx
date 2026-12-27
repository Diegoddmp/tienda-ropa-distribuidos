import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './app/App.jsx';
import ErrorDePagina from './shared/ui/ErrorDePagina.jsx';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorDePagina>
      <App />
    </ErrorDePagina>
  </React.StrictMode>,
);