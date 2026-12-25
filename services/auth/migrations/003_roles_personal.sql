-- Roles del personal de la tienda. Solo agrega filas: no cambia usuarios ni roles existentes.
-- Lo que puede hacer cada rol se define en packages/shared/src/security/permissions.js.
INSERT INTO roles (nombre, descripcion) VALUES
    ('vendedor', 'Atiende pedidos: consulta, entrega y cancela; ve los pagos'),
    ('bodeguero', 'Prepara y envía pedidos; ajusta el inventario')
ON CONFLICT (nombre) DO NOTHING;
