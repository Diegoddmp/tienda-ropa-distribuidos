-- Repartidores propios de la tienda y sus viajes: salen con varios pedidos, los entregan en orden y vuelven.
CREATE TABLE IF NOT EXISTS repartidores (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(80) NOT NULL,
    vehiculo VARCHAR(60) NOT NULL,
    placa VARCHAR(12) NOT NULL UNIQUE,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO repartidores (nombre, vehiculo, placa) VALUES
    ('Carlos Vega', 'Moto roja', 'LU-204A'), ('Daniela Ríos', 'Moto azul', 'LU-318B'),
    ('Mateo Salas', 'Furgoneta blanca', 'LU-0427'), ('Lucía Paredes', 'Moto negra', 'LU-552C')
ON CONFLICT (placa) DO NOTHING;

CREATE TABLE IF NOT EXISTS viajes (
    id BIGSERIAL PRIMARY KEY,
    repartidor_id INTEGER NOT NULL REFERENCES repartidores(id),
    estado VARCHAR(12) NOT NULL DEFAULT 'entregando' CHECK (estado IN ('entregando','regresando','terminado')),
    salio_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Tramo de regreso: desde dónde y desde cuándo vuelve a la tienda.
    regreso_lat DOUBLE PRECISION,
    regreso_lng DOUBLE PRECISION,
    regreso_desde TIMESTAMPTZ,
    termino_en TIMESTAMPTZ
);
-- Un repartidor no puede estar en dos viajes a la vez.
CREATE UNIQUE INDEX IF NOT EXISTS uq_viaje_activo ON viajes(repartidor_id) WHERE estado <> 'terminado';

-- El repartidor se asigna al salir, no al comprar. Estas tres columnas guardan quién lo entregó.
ALTER TABLE entregas ALTER COLUMN repartidor DROP NOT NULL;
ALTER TABLE entregas ALTER COLUMN vehiculo DROP NOT NULL;
ALTER TABLE entregas ALTER COLUMN placa DROP NOT NULL;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS direccion VARCHAR(200);
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS tipo_envio VARCHAR(10) NOT NULL DEFAULT 'hoy' CHECK (tipo_envio IN ('hoy','manana'));
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS fecha_entrega DATE;
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS viaje_id BIGINT REFERENCES viajes(id);
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS orden INTEGER;
CREATE INDEX IF NOT EXISTS idx_entregas_viaje ON entregas(viaje_id, orden);
-- Lo que aún no salió queda sin repartidor: antes se asignaba por el número de pedido.
UPDATE entregas e SET repartidor = NULL, vehiculo = NULL, placa = NULL
FROM pedidos p WHERE p.id = e.pedido_id AND p.estado IN ('pendiente','preparando');
