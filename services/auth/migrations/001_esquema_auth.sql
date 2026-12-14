-- Base auth_db (servicio Auth): identidad, roles, direcciones y auditoría.
-- IF NOT EXISTS: también se puede aplicar sobre una base que ya tenga estas tablas.

CREATE TABLE IF NOT EXISTS roles (
    id SMALLSERIAL PRIMARY KEY,
    nombre VARCHAR(40) NOT NULL UNIQUE,
    descripcion TEXT
);

CREATE TABLE IF NOT EXISTS usuarios (
    id BIGSERIAL PRIMARY KEY,
    rol_id SMALLINT NOT NULL REFERENCES roles(id),
    nombre VARCHAR(100) NOT NULL,
    apellido VARCHAR(100) NOT NULL DEFAULT '',
    correo VARCHAR(180) NOT NULL,
    password_hash TEXT NOT NULL,
    telefono VARCHAR(25),
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Correos únicos independientemente de mayúsculas/minúsculas.
CREATE UNIQUE INDEX IF NOT EXISTS uq_usuarios_correo_insensible ON usuarios (LOWER(correo));

CREATE TABLE IF NOT EXISTS direcciones (
    id BIGSERIAL PRIMARY KEY,
    usuario_id BIGINT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    etiqueta VARCHAR(60) NOT NULL DEFAULT 'Casa',
    destinatario VARCHAR(120) NOT NULL,
    telefono VARCHAR(25),
    provincia VARCHAR(100) NOT NULL,
    ciudad VARCHAR(100) NOT NULL,
    direccion TEXT NOT NULL,
    referencia TEXT,
    principal BOOLEAN NOT NULL DEFAULT FALSE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_direccion_principal_por_usuario
    ON direcciones(usuario_id) WHERE principal = TRUE;

CREATE TABLE IF NOT EXISTS auditoria_eventos (
    id BIGSERIAL PRIMARY KEY,
    usuario_id BIGINT REFERENCES usuarios(id),
    accion VARCHAR(100) NOT NULL,
    entidad VARCHAR(80) NOT NULL,
    entidad_id BIGINT,
    detalles JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_origen INET,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auditoria_fecha ON auditoria_eventos(creado_en DESC);

INSERT INTO roles (nombre, descripcion) VALUES
    ('cliente', 'Compra y consulta sus pedidos'),
    ('administrador', 'Gestiona productos, inventario y pedidos')
ON CONFLICT (nombre) DO NOTHING;
