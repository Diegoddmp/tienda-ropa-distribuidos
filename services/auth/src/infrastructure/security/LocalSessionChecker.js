// Verificador de sesión de Auth. Los demás servicios usan SessionChecker (HTTP a /api/auth/me);
// Auth es la fuente de la verdad y NO se llama a sí mismo: el middleware solo valida el JWT
// y la revocación se comprueba en SessionService contra su propia base (sesiones_revocadas).
// Cumple la misma interfaz que SessionChecker (sustitución de Liskov).
class LocalSessionChecker {
    get habilitado() {
        return false;
    }

    async comprobar() {}
}

module.exports = { LocalSessionChecker };
