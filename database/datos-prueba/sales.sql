-- DATOS DE PRUEBA · sales_db (contenedor sales-db). Todo es ficticio.
-- Usa los ids de variante de catalog.sql y los ids de usuario de auth.sql.
-- Se puede ejecutar varias veces: lo que ya existe no se duplica.
BEGIN;

-- Stock actual por variante (ya descontadas las compras de abajo).
INSERT INTO inventario (variante_id, producto_id, stock)
VALUES
    (1001, 1001, 8), (1002, 1001, 8), (1003, 1001, 1),
    (1004, 1002, 6), (1005, 1002, 0),
    (1006, 1003, 3), (1007, 1003, 3),
    (1008, 1004, 5),
    (1009, 1005, 19),
    (1010, 1006, 2),
    (1011, 1007, 7), (1012, 1007, 5),
    -- Hombre
    (1013, 1008, 6), (1014, 1008, 4),
    (1015, 1009, 5), (1016, 1009, 5),
    (1017, 1010, 3),
    (1018, 1011, 2), (1019, 1011, 3),
    (1020, 1012, 9), (1021, 1012, 7),
    -- Mujer
    (1022, 1013, 6), (1023, 1013, 6),
    (1024, 1014, 4), (1025, 1014, 3),
    (1026, 1015, 5), (1027, 1015, 5),
    (1028, 1016, 2),
    (1029, 1017, 4),
    (1030, 1018, 6),
    -- Niños
    (1031, 1019, 10), (1032, 1019, 8),
    (1033, 1020, 7), (1034, 1020, 7),
    (1035, 1021, 3), (1036, 1021, 4),
    (1037, 1022, 4), (1038, 1022, 5),
    (1039, 1023, 6),
    (1040, 1024, 9)
ON CONFLICT DO NOTHING;

-- Stock de la ampliación del catálogo (productos 2001 a 2038).
INSERT INTO inventario (variante_id, producto_id, stock)
VALUES
    (2001, 2001, 7), (2002, 2001, 5), (2003, 2001, 12), (2004, 2002, 10), (2005, 2002, 8),
    (2006, 2003, 6), (2007, 2003, 4), (2008, 2004, 11), (2009, 2005, 9), (2010, 2006, 7),
    (2011, 2006, 5), (2012, 2007, 12), (2013, 2007, 10), (2014, 2008, 8), (2015, 2008, 6),
    (2016, 2009, 4), (2017, 2009, 11), (2018, 2010, 9), (2019, 2010, 7), (2020, 2010, 5),
    (2021, 2011, 12), (2022, 2012, 10), (2023, 2012, 8), (2024, 2013, 6), (2025, 2013, 4),
    (2026, 2013, 11), (2027, 2014, 9), (2028, 2014, 7), (2029, 2015, 5), (2030, 2015, 12),
    (2031, 2016, 10), (2032, 2016, 8), (2033, 2017, 6), (2034, 2018, 4), (2035, 2019, 11),
    (2036, 2019, 9), (2037, 2020, 7), (2038, 2020, 5), (2039, 2021, 12), (2040, 2021, 10),
    (2041, 2022, 8), (2042, 2023, 6), (2043, 2023, 4), (2044, 2024, 11), (2045, 2024, 9),
    (2046, 2025, 7), (2047, 2026, 5), (2048, 2027, 12), (2049, 2028, 10), (2050, 2028, 8),
    (2051, 2029, 6), (2052, 2030, 4), (2053, 2031, 11), (2054, 2032, 9), (2055, 2033, 7),
    (2056, 2034, 5), (2057, 2035, 12), (2058, 2036, 10), (2059, 2037, 8), (2060, 2038, 6),
    (2061, 2038, 4), (2062, 2038, 11)
ON CONFLICT DO NOTHING;

-- Pedidos: uno entregado, uno pendiente y uno cancelado (con reembolso).
INSERT INTO pedidos (id, usuario_id, nombre_cliente, telefono_contacto, direccion_entrega, total, estado, fecha_pedido)
VALUES
    (1001, 1002, 'Ana Cliente', '0990000002', 'Av. Ficticia N12-34, Quito', 40.80, 'entregado', NOW() - INTERVAL '3 days'),
    (1002, 1003, 'Luis Cliente', '0990000003', 'Calle de Prueba 456, Guayaquil', 59.90, 'pendiente', NOW() - INTERVAL '2 hours'),
    (1003, 1002, 'Ana Cliente', '0990000002', 'Av. Ficticia N12-34, Quito', 42.00, 'cancelado', NOW() - INTERVAL '1 day')
ON CONFLICT DO NOTHING;

INSERT INTO detalle_pedido (id, pedido_id, variante_id, cantidad, precio_unitario, nombre_producto, talla, color)
VALUES
    (1001, 1001, 1001, 2, 12.90, 'Camiseta básica algodón', 'S', 'Blanco'),
    (1002, 1001, 1009, 1, 15.00, 'Gorra deportiva', 'UNICA', 'Negro'),
    (1003, 1002, 1006, 1, 59.90, 'Chaqueta impermeable', 'M', 'Verde'),
    (1004, 1003, 1008, 1, 42.00, 'Vestido floral', 'S', 'Rojo')
ON CONFLICT (id) DO UPDATE SET nombre_producto = EXCLUDED.nombre_producto;

INSERT INTO historial_estado_pedido (id, pedido_id, estado_anterior, estado_nuevo, cambiado_por, observacion, fecha_cambio)
VALUES
    (1001, 1001, NULL, 'pendiente', 1002, 'Pedido creado', NOW() - INTERVAL '3 days'),
    (1002, 1001, 'pendiente', 'preparando', 1001, NULL, NOW() - INTERVAL '3 days' + INTERVAL '1 hour'),
    (1003, 1001, 'preparando', 'enviado', 1001, NULL, NOW() - INTERVAL '2 days'),
    (1004, 1001, 'enviado', 'entregado', 1001, NULL, NOW() - INTERVAL '1 day'),
    (1005, 1002, NULL, 'pendiente', 1003, 'Pedido creado', NOW() - INTERVAL '2 hours'),
    (1006, 1003, NULL, 'pendiente', 1002, 'Pedido creado', NOW() - INTERVAL '1 day'),
    (1007, 1003, 'pendiente', 'cancelado', 1002, 'Cancelado por el cliente', NOW() - INTERVAL '20 hours')
ON CONFLICT (id) DO UPDATE SET observacion = EXCLUDED.observacion;

INSERT INTO movimientos_inventario (id, variante_id, pedido_id, usuario_id, tipo, cantidad_delta, stock_anterior, stock_nuevo, motivo, creado_en)
VALUES
    (1001, 1001, 1001, 1002, 'SALIDA', -2, 10, 8, 'Pedido 1001', NOW() - INTERVAL '3 days'),
    (1002, 1009, 1001, 1002, 'SALIDA', -1, 20, 19, 'Pedido 1001', NOW() - INTERVAL '3 days'),
    (1003, 1006, 1002, 1003, 'SALIDA', -1, 4, 3, 'Pedido 1002', NOW() - INTERVAL '2 hours'),
    (1004, 1008, 1003, 1002, 'SALIDA', -1, 5, 4, 'Pedido 1003', NOW() - INTERVAL '1 day'),
    (1005, 1008, 1003, 1002, 'DEVOLUCION', 1, 4, 5, 'Cancelación del pedido 1003', NOW() - INTERVAL '20 hours')
ON CONFLICT (id) DO UPDATE SET motivo = EXCLUDED.motivo;

-- Pagos simulados: aprobados, reembolsado y un intento rechazado (sin pedido).
INSERT INTO pagos (id, referencia, pedido_id, usuario_id, clave_idempotencia, monto, marca, ultimos4, estado, motivo, creado_en)
VALUES
    (1001, 'SIM-PRUEBA-1001', 1001, 1002, 'a0000000-0000-4000-8000-000000001001', 40.80, 'visa', '4242', 'aprobado', 'Aprobada', NOW() - INTERVAL '3 days'),
    (1002, 'SIM-PRUEBA-1002', 1002, 1003, 'a0000000-0000-4000-8000-000000001002', 59.90, 'mastercard', '4444', 'aprobado', 'Aprobada', NOW() - INTERVAL '2 hours'),
    (1003, 'SIM-PRUEBA-1003', 1003, 1002, 'a0000000-0000-4000-8000-000000001003', 42.00, 'visa', '4242', 'reembolsado', 'Aprobada', NOW() - INTERVAL '1 day'),
    (1004, 'SIM-PRUEBA-1004', NULL, 1003, 'a0000000-0000-4000-8000-000000001004', 59.90, 'visa', '9995', 'rechazado', 'Fondos insuficientes', NOW() - INTERVAL '3 hours')
ON CONFLICT DO NOTHING;

INSERT INTO notificaciones (id, usuario_id, pedido_id, tipo, mensaje, leida)
VALUES
    (1001, 1002, 1001, 'pedido_estado', 'Tu pedido 1001 fue entregado', TRUE),
    (1002, 1003, 1002, 'pedido_creado', 'Recibimos tu pedido 1002', FALSE)
ON CONFLICT DO NOTHING;

SELECT setval('pedidos_id_seq', GREATEST((SELECT MAX(id) FROM pedidos), 1));
SELECT setval('detalle_pedido_id_seq', GREATEST((SELECT MAX(id) FROM detalle_pedido), 1));
SELECT setval('historial_estado_pedido_id_seq', GREATEST((SELECT MAX(id) FROM historial_estado_pedido), 1));
SELECT setval('movimientos_inventario_id_seq', GREATEST((SELECT MAX(id) FROM movimientos_inventario), 1));
SELECT setval('pagos_id_seq', GREATEST((SELECT MAX(id) FROM pagos), 1));
SELECT setval('notificaciones_id_seq', GREATEST((SELECT MAX(id) FROM notificaciones), 1));

COMMIT;

SELECT p.id, p.nombre_cliente, p.total, p.estado, pg.estado AS pago
FROM pedidos p LEFT JOIN pagos pg ON pg.pedido_id = p.id
WHERE p.id BETWEEN 1001 AND 1003 ORDER BY p.id;
