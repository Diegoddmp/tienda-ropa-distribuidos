-- DATOS DE PRUEBA · auth_db (contenedor auth-db). Todo es ficticio.
-- Ejecutar con scripts/cargar-datos-prueba.ps1 o:
--   Get-Content database/datos-prueba/auth.sql -Raw | docker compose exec -T auth-db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
-- Se puede ejecutar varias veces: lo que ya existe no se duplica.
-- Contraseña de todas las cuentas: Prueba123!
BEGIN;

INSERT INTO usuarios (id, rol_id, nombre, apellido, correo, password_hash, telefono)
VALUES
    (1001, (SELECT id FROM roles WHERE nombre = 'administrador'), 'Admin', 'Prueba', 'admin@tienda.test',
     '$2b$10$/gQDcnCeDHZeWxBwsuQ/Ou2mHucoXx6FWdR7vXDrHO/uVsErfiEcm', '0990000001'),
    (1002, (SELECT id FROM roles WHERE nombre = 'cliente'), 'Ana', 'Cliente', 'ana@tienda.test',
     '$2b$10$/gQDcnCeDHZeWxBwsuQ/Ou2mHucoXx6FWdR7vXDrHO/uVsErfiEcm', '0990000002'),
    (1003, (SELECT id FROM roles WHERE nombre = 'cliente'), 'Luis', 'Cliente', 'luis@tienda.test',
     '$2b$10$/gQDcnCeDHZeWxBwsuQ/Ou2mHucoXx6FWdR7vXDrHO/uVsErfiEcm', '0990000003')
ON CONFLICT DO NOTHING;

INSERT INTO direcciones (id, usuario_id, etiqueta, destinatario, telefono, provincia, ciudad, direccion, referencia, principal)
VALUES
    (1001, 1002, 'Casa', 'Ana Cliente', '0990000002', 'Pichincha', 'Quito', 'Av. Ficticia N12-34', 'Junto al parque', TRUE),
    (1002, 1003, 'Trabajo', 'Luis Cliente', '0990000003', 'Guayas', 'Guayaquil', 'Calle de Prueba 456', NULL, TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO auditoria_eventos (id, usuario_id, accion, entidad, entidad_id, detalles)
VALUES (1001, 1001, 'datos_prueba_cargados', 'usuario', 1001, '{"origen":"database/datos-prueba"}')
ON CONFLICT DO NOTHING;

-- Las secuencias siguen después de los ids de prueba.
SELECT setval('usuarios_id_seq', GREATEST((SELECT MAX(id) FROM usuarios), 1));
SELECT setval('direcciones_id_seq', GREATEST((SELECT MAX(id) FROM direcciones), 1));
SELECT setval('auditoria_eventos_id_seq', GREATEST((SELECT MAX(id) FROM auditoria_eventos), 1));

COMMIT;

SELECT u.id, u.correo, r.nombre AS rol FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.correo LIKE '%@tienda.test' ORDER BY u.id;
