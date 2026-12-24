-- Clasificación del catálogo por público: cada producto es para hombre, mujer, niños o unisex.
-- La categoría sigue indicando el tipo de prenda (camisetas, pantalones, calzado...).
ALTER TABLE productos
    ADD COLUMN publico VARCHAR(10) NOT NULL DEFAULT 'unisex'
        CHECK (publico IN ('hombre', 'mujer', 'ninos', 'unisex'));
CREATE INDEX idx_productos_publico ON productos (publico);

-- Tipos de prenda adicionales para cubrir los tres públicos.
INSERT INTO categorias (nombre, descripcion) VALUES
    ('Camisas', 'Camisas formales y casuales'),
    ('Blusas', 'Blusas y tops'),
    ('Faldas', 'Faldas cortas, midi y largas'),
    ('Pijamas', 'Pijamas y ropa de dormir')
ON CONFLICT (nombre) DO NOTHING;
