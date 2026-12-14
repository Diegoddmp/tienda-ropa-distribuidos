import { createContext, useContext } from 'react';

export const AuthContext = createContext(null);

// { usuario, token, esAdmin, iniciarSesion, registrarse, iniciarConGoogle, cerrarSesion, avisoSesion }
export function useAuth() {
  const contexto = useContext(AuthContext);
  if (!contexto) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return contexto;
}
