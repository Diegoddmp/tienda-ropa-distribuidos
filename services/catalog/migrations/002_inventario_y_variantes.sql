ALTER TABLE productos ADD COLUMN inventario_pendiente BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE variantes_producto
    ADD COLUMN activo BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN inventario_pendiente BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE altas_inventario (
    id BIGSERIAL PRIMARY KEY,
    producto_id INTEGER NOT NULL REFERENCES productos(id),
    usuario_id BIGINT NOT NULL,
    variantes JSONB NOT NULL,
    habilita_producto BOOLEAN NOT NULL,
    reintentar_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_altas_inventario_reintento ON altas_inventario (reintentar_en, id);
