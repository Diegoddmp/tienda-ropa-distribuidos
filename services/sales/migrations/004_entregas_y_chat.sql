-- Entrega de cada pedido (reparto SIMULADO: no hay GPS real) y su chat.
CREATE TABLE IF NOT EXISTS entregas (
    pedido_id BIGINT PRIMARY KEY REFERENCES pedidos(id),
    repartidor VARCHAR(80) NOT NULL,
    vehiculo VARCHAR(60) NOT NULL,
    placa VARCHAR(12) NOT NULL,
    -- Punto de partida del tramo actual: la tienda o, si el destino cambió en camino, donde iba el repartidor.
    origen_lat DOUBLE PRECISION NOT NULL,
    origen_lng DOUBLE PRECISION NOT NULL,
    destino_lat DOUBLE PRECISION NOT NULL,
    destino_lng DOUBLE PRECISION NOT NULL,
    referencia VARCHAR(160),
    destino_elegido BOOLEAN NOT NULL DEFAULT FALSE,
    -- Solo informativo: no modifica pedidos.total ni el pago.
    recargo NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (recargo >= 0),
    -- Nulo: el tramo empezó cuando el pedido pasó a 'enviado' (pedidos.actualizado_en).
    tramo_desde TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS mensajes_pedido (
    id BIGSERIAL PRIMARY KEY,
    pedido_id BIGINT NOT NULL REFERENCES pedidos(id),
    autor VARCHAR(12) NOT NULL CHECK (autor IN ('cliente','tienda','repartidor')),
    texto VARCHAR(500) NOT NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mensajes_pedido ON mensajes_pedido(pedido_id, id);
