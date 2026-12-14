-- Base catalog_db (servicio Catalog): categorías, productos y variantes.
-- El stock NO vive aquí: pertenece a Sales (tabla inventario de sales_db), que lo
-- descuenta en la misma transacción que el pedido y el pago.

CREATE TABLE IF NOT EXISTS categorias (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(80) NOT NULL UNIQUE,
    descripcion TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS productos (
    id SERIAL PRIMARY KEY,
    categoria_id INTEGER NOT NULL REFERENCES categorias(id),
    nombre VARCHAR(120) NOT NULL,
    descripcion VARCHAR(1000) NOT NULL DEFAULT '',
    precio NUMERIC(10,2) NOT NULL CHECK (precio > 0),
    imagen_url VARCHAR(800),
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS variantes_producto (
    id SERIAL PRIMARY KEY,
    producto_id INTEGER NOT NULL REFERENCES productos(id),
    talla VARCHAR(12) NOT NULL CHECK (talla IN ('XS','S','M','L','XL','UNICA')),
    color VARCHAR(50) NOT NULL,
    sku VARCHAR(80) UNIQUE,
    UNIQUE (producto_id, talla, color)
);

CREATE INDEX IF NOT EXISTS idx_productos_categoria ON productos(categoria_id);
CREATE INDEX IF NOT EXISTS idx_variantes_producto ON variantes_producto(producto_id);

INSERT INTO categorias (nombre, descripcion) VALUES
    ('Camisetas', 'Camisetas deportivas y casuales'),
    ('Pantalones', 'Jeans y pantalones de vestir'),
    ('Chaquetas', 'Chaquetas, abrigos y chompas'),
    ('Vestidos', 'Vestidos casuales y elegantes'),
    ('Accesorios', 'Accesorios de moda'),
    ('Calzado', 'Zapatos y zapatillas'),
    ('Ropa deportiva', 'Ropa para hacer deporte'),
    ('Sudaderas', 'Sudaderas y hoodies')
ON CONFLICT (nombre) DO NOTHING;
