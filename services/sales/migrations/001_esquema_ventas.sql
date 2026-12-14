-- Base sales_db (servicio Sales): inventario, pedidos, movimientos y notificaciones.
-- Con una base por servicio no hay llaves foráneas hacia usuarios (auth_db) ni hacia
-- variantes_producto (catalog_db): esos identificadores se guardan como referencias
-- lógicas y se validan por API. Las llaves foráneas internas de esta base se conservan.

-- Stock por variante. variante_id y producto_id son los identificadores de Catalog.
CREATE TABLE IF NOT EXISTS inventario (
    variante_id INTEGER PRIMARY KEY,
    producto_id INTEGER NOT NULL,
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_inventario_producto ON inventario(producto_id);

CREATE TABLE IF NOT EXISTS pedidos (
    id BIGSERIAL PRIMARY KEY,
    usuario_id BIGINT,                         -- Usuario de auth_db. Nulo en pedidos del primer parcial
    nombre_cliente VARCHAR(100) NOT NULL,      -- Nombre histórico de quien compró
    telefono_contacto VARCHAR(25),
    direccion_entrega TEXT,                     -- Copia de la dirección al comprar
    total NUMERIC(10,2) NOT NULL CHECK (total >= 0),
    estado VARCHAR(20) NOT NULL DEFAULT 'pendiente'
        CHECK (estado IN ('pendiente','preparando','enviado','entregado','cancelado')),
    fecha_pedido TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS detalle_pedido (
    id BIGSERIAL PRIMARY KEY,
    pedido_id BIGINT NOT NULL REFERENCES pedidos(id),
    variante_id INTEGER NOT NULL,              -- Variante de catalog_db
    cantidad INTEGER NOT NULL CHECK (cantidad > 0),
    precio_unitario NUMERIC(10,2) NOT NULL CHECK (precio_unitario > 0),
    nombre_producto VARCHAR(120),              -- Instantánea del producto al comprar
    talla VARCHAR(12),
    color VARCHAR(50)
);

CREATE TABLE IF NOT EXISTS historial_estado_pedido (
    id BIGSERIAL PRIMARY KEY,
    pedido_id BIGINT NOT NULL REFERENCES pedidos(id),
    estado_anterior VARCHAR(20),
    estado_nuevo VARCHAR(20) NOT NULL,
    cambiado_por BIGINT,                       -- Usuario de auth_db
    observacion TEXT,
    fecha_cambio TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS movimientos_inventario (
    id BIGSERIAL PRIMARY KEY,
    variante_id INTEGER NOT NULL,              -- Variante de catalog_db
    pedido_id BIGINT REFERENCES pedidos(id),
    usuario_id BIGINT,                         -- Usuario de auth_db
    tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('INGRESO','SALIDA','AJUSTE','DEVOLUCION')),
    cantidad_delta INTEGER NOT NULL CHECK (cantidad_delta <> 0),
    stock_anterior INTEGER NOT NULL CHECK (stock_anterior >= 0),
    stock_nuevo INTEGER NOT NULL CHECK (stock_nuevo >= 0),
    motivo TEXT,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Carrito persistente (reservado; el frontend usa el carrito en memoria).
CREATE TABLE IF NOT EXISTS carritos (
    id BIGSERIAL PRIMARY KEY,
    usuario_id BIGINT NOT NULL UNIQUE,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS carrito_detalle (
    id BIGSERIAL PRIMARY KEY,
    carrito_id BIGINT NOT NULL REFERENCES carritos(id) ON DELETE CASCADE,
    variante_id INTEGER NOT NULL,
    cantidad INTEGER NOT NULL CHECK (cantidad > 0),
    UNIQUE (carrito_id, variante_id)
);

CREATE TABLE IF NOT EXISTS notificaciones (
    id BIGSERIAL PRIMARY KEY,
    usuario_id BIGINT NOT NULL,
    pedido_id BIGINT REFERENCES pedidos(id),
    tipo VARCHAR(60) NOT NULL,
    mensaje TEXT NOT NULL,
    leida BOOLEAN NOT NULL DEFAULT FALSE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS eventos_outbox (
    id BIGSERIAL PRIMARY KEY,
    tipo VARCHAR(100) NOT NULL,
    agregado VARCHAR(80) NOT NULL,
    agregado_id BIGINT NOT NULL,
    payload JSONB NOT NULL,
    publicado BOOLEAN NOT NULL DEFAULT FALSE,
    intentos INTEGER NOT NULL DEFAULT 0 CHECK (intentos >= 0),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    publicado_en TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_pedidos_usuario_fecha ON pedidos(usuario_id, fecha_pedido DESC);
CREATE INDEX IF NOT EXISTS idx_pedidos_estado_fecha ON pedidos(estado, fecha_pedido DESC);
CREATE INDEX IF NOT EXISTS idx_detalle_pedido ON detalle_pedido(pedido_id);
CREATE INDEX IF NOT EXISTS idx_historial_pedido_fecha ON historial_estado_pedido(pedido_id, fecha_cambio DESC);
CREATE INDEX IF NOT EXISTS idx_movimientos_variante_fecha ON movimientos_inventario(variante_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_notificaciones_usuario ON notificaciones(usuario_id, leida, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_outbox_pendiente ON eventos_outbox(id) WHERE publicado = FALSE;
