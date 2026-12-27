-- Una sola conversación por cliente con la tienda, abierta las 24 horas (ya no una por pedido).
-- usuario_id es el cliente de la conversación (la cuenta vive en Auth: aquí no hay clave foránea).
CREATE TABLE IF NOT EXISTS mensajes (
    id BIGSERIAL PRIMARY KEY,
    usuario_id BIGINT NOT NULL,
    autor VARCHAR(8) NOT NULL CHECK (autor IN ('cliente', 'tienda')),
    texto VARCHAR(500) NOT NULL,
    -- Nombre que tenía el cliente al escribir: la lista de la tienda no depende de Auth.
    nombre_cliente VARCHAR(120),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    leido_en TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_mensajes_usuario ON mensajes(usuario_id, id);

-- Los chats por pedido pasan a la conversación de su cliente, en el mismo orden.
INSERT INTO mensajes (usuario_id, autor, texto, nombre_cliente, creado_en, leido_en)
SELECT p.usuario_id, m.autor, m.texto, p.nombre_cliente, m.creado_en, m.leido_en
FROM mensajes_pedido m JOIN pedidos p ON p.id = m.pedido_id
WHERE m.autor IN ('cliente', 'tienda') AND p.usuario_id IS NOT NULL
ORDER BY m.id;

DROP TABLE mensajes_pedido;

-- Los avisos de mensajes recuerdan de qué cliente son: al abrir su conversación quedan leídos.
ALTER TABLE notificaciones ADD COLUMN IF NOT EXISTS cliente_id BIGINT;
UPDATE notificaciones n SET cliente_id = p.usuario_id
FROM pedidos p
WHERE p.id = n.pedido_id AND n.tipo IN ('mensaje_pedido', 'emergencia', 'mensaje_tienda');
