-- Pagos simulados (sin dinero real). Estados del pago separados del estado de entrega del pedido.
-- - Un pago aprobado siempre tiene pedido; un pago rechazado no crea pedido (pedido_id nulo).
-- - Nunca se guarda el número completo de la tarjeta ni el CVV: solo marca y últimos 4 dígitos.
-- - clave_idempotencia: el mismo intento (doble clic, reintento, respuesta perdida) no se cobra dos veces.
-- - Los pedidos históricos no reciben pagos: no se marcan como pagados sin evidencia.

CREATE TABLE IF NOT EXISTS pagos (
    id BIGSERIAL PRIMARY KEY,
    referencia VARCHAR(40) NOT NULL UNIQUE,
    pedido_id BIGINT REFERENCES pedidos(id),
    usuario_id BIGINT NOT NULL,                       -- Usuario de auth_db
    clave_idempotencia UUID NOT NULL,
    monto NUMERIC(10,2) NOT NULL CHECK (monto >= 0),
    moneda CHAR(3) NOT NULL DEFAULT 'USD' CHECK (moneda = 'USD'),
    metodo VARCHAR(30) NOT NULL DEFAULT 'tarjeta_simulada' CHECK (metodo IN ('tarjeta_simulada')),
    marca VARCHAR(20),
    ultimos4 CHAR(4) CHECK (ultimos4 ~ '^[0-9]{4}$'),
    estado VARCHAR(20) NOT NULL
        CHECK (estado IN ('pendiente','aprobado','rechazado','reembolsado','cancelado')),
    motivo VARCHAR(200),
    simulado BOOLEAN NOT NULL DEFAULT TRUE CHECK (simulado),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_pagos_idempotencia UNIQUE (usuario_id, clave_idempotencia),
    CONSTRAINT ck_pago_aprobado_con_pedido
        CHECK (estado NOT IN ('aprobado','reembolsado') OR pedido_id IS NOT NULL)
);

-- Un pedido tiene como máximo un pago aprobado (o ya reembolsado).
CREATE UNIQUE INDEX IF NOT EXISTS uq_pagos_pedido_efectivo
    ON pagos(pedido_id) WHERE estado IN ('aprobado','reembolsado');
CREATE INDEX IF NOT EXISTS idx_pagos_usuario_fecha ON pagos(usuario_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_pagos_estado_fecha ON pagos(estado, creado_en DESC);
