-- DATOS DE PRUEBA · catalog_db (contenedor catalog-db). Todo es ficticio.
-- El stock NO va aquí: está en sales.sql (tabla inventario de sales_db), con los mismos ids de variante.
-- Se puede ejecutar varias veces: lo que ya existe no se duplica.
BEGIN;

INSERT INTO productos (id, categoria_id, nombre, descripcion, precio, imagen_url, activo)
VALUES
    (1001, (SELECT id FROM categorias WHERE nombre = 'Camisetas'), 'Camiseta básica algodón', 'Camiseta de algodón peinado, corte regular.', 12.90, '/img/productos/camiseta-basica.svg', TRUE),
    (1002, (SELECT id FROM categorias WHERE nombre = 'Pantalones'), 'Jean slim azul', 'Jean elástico de tiro medio.', 34.50, '/img/productos/jean-slim.svg', TRUE),
    (1003, (SELECT id FROM categorias WHERE nombre = 'Chaquetas'), 'Chaqueta impermeable', 'Chaqueta liviana con capucha.', 59.90, '/img/productos/chaqueta-impermeable.svg', TRUE),
    (1004, (SELECT id FROM categorias WHERE nombre = 'Vestidos'), 'Vestido floral', 'Vestido midi con estampado floral.', 42.00, '/img/productos/vestido-floral.svg', TRUE),
    (1005, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Gorra deportiva', 'Gorra ajustable de tela respirable.', 15.00, '/img/productos/gorra-deportiva.svg', TRUE),
    (1006, (SELECT id FROM categorias WHERE nombre = 'Calzado'), 'Zapatillas urbanas', 'Zapatillas blancas de suela ligera.', 79.99, '/img/productos/zapatillas-urbanas.svg', TRUE),
    (1007, (SELECT id FROM categorias WHERE nombre = 'Sudaderas'), 'Hoodie gris', 'Sudadera con capucha y bolsillo canguro.', 39.90, '/img/productos/hoodie-gris.svg', TRUE)
-- Al repetir la carga se restauran los textos de prueba (por ejemplo, si una carga anterior dañó las tildes).
-- La imagen solo se pone si el producto no tiene una: no pisa una foto que ya hayas asignado.
ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre, descripcion = EXCLUDED.descripcion,
    imagen_url = COALESCE(productos.imagen_url, EXCLUDED.imagen_url);

INSERT INTO variantes_producto (id, producto_id, talla, color, sku)
VALUES
    (1001, 1001, 'S', 'Blanco', 'PRB-CAM-S-BLA'),
    (1002, 1001, 'M', 'Blanco', 'PRB-CAM-M-BLA'),
    (1003, 1001, 'L', 'Negro', 'PRB-CAM-L-NEG'),   -- 1 unidad: sirve para probar "última unidad"
    (1004, 1002, 'M', 'Azul', 'PRB-JEA-M-AZU'),
    (1005, 1002, 'L', 'Azul', 'PRB-JEA-L-AZU'),    -- agotada
    (1006, 1003, 'M', 'Verde', 'PRB-CHA-M-VER'),
    (1007, 1003, 'XL', 'Negro', 'PRB-CHA-XL-NEG'),
    (1008, 1004, 'S', 'Rojo', 'PRB-VES-S-ROJ'),
    (1009, 1005, 'UNICA', 'Negro', 'PRB-GOR-U-NEG'),
    (1010, 1006, 'UNICA', 'Blanco', 'PRB-ZAP-U-BLA'),
    (1011, 1007, 'M', 'Gris', 'PRB-HOO-M-GRI'),
    (1012, 1007, 'L', 'Gris', 'PRB-HOO-L-GRI')
ON CONFLICT DO NOTHING;

SELECT setval('productos_id_seq', GREATEST((SELECT MAX(id) FROM productos), 1));
SELECT setval('variantes_producto_id_seq', GREATEST((SELECT MAX(id) FROM variantes_producto), 1));

COMMIT;

SELECT p.id, p.nombre, p.precio, COUNT(v.id) AS variantes
FROM productos p LEFT JOIN variantes_producto v ON v.producto_id = p.id
WHERE p.id BETWEEN 1001 AND 1007 GROUP BY p.id ORDER BY p.id;
