-- DATOS DE PRUEBA · catalog_db (contenedor catalog-db). Todo es ficticio.
-- El stock NO va aquí: está en sales.sql (tabla inventario de sales_db), con los mismos ids de variante.
-- Se puede ejecutar varias veces: lo que ya existe no se duplica.
-- Cada producto tiene un público (hombre, mujer, ninos o unisex) y su foto está en la carpeta
-- del mismo nombre: imagenes/productos/<publico>/. Créditos y licencias: imagenes/productos/CREDITOS.md
BEGIN;

INSERT INTO productos (id, categoria_id, nombre, descripcion, precio, imagen_url, publico, activo)
VALUES
    -- Hombre
    (1001, (SELECT id FROM categorias WHERE nombre = 'Camisetas'), 'Camiseta básica algodón', 'Camiseta de algodón peinado, corte regular.', 12.90, '/img/productos/hombre/camiseta-basica.jpg', 'hombre', TRUE),
    (1002, (SELECT id FROM categorias WHERE nombre = 'Pantalones'), 'Jean slim azul', 'Jean elástico de tiro medio.', 34.50, '/img/productos/hombre/jean-slim.jpg', 'hombre', TRUE),
    (1003, (SELECT id FROM categorias WHERE nombre = 'Chaquetas'), 'Chaqueta impermeable', 'Chaqueta liviana con capucha.', 59.90, '/img/productos/hombre/chaqueta-impermeable.jpg', 'hombre', TRUE),
    (1008, (SELECT id FROM categorias WHERE nombre = 'Camisas'), 'Camisa Oxford', 'Camisa de manga larga con cuello abotonado.', 29.90, '/img/productos/hombre/camisa-oxford.jpg', 'hombre', TRUE),
    (1009, (SELECT id FROM categorias WHERE nombre = 'Pantalones'), 'Pantalón chino', 'Pantalón de gabardina, corte recto.', 32.00, '/img/productos/hombre/pantalon-chino.jpg', 'hombre', TRUE),
    (1010, (SELECT id FROM categorias WHERE nombre = 'Calzado'), 'Zapatos de cuero', 'Zapatos Oxford de cuero con suela de cuero.', 89.00, '/img/productos/hombre/zapatos-cuero.jpg', 'hombre', TRUE),
    (1011, (SELECT id FROM categorias WHERE nombre = 'Chaquetas'), 'Blazer clásico', 'Blazer azul marino de dos botones.', 74.90, '/img/productos/hombre/blazer-clasico.jpg', 'hombre', TRUE),
    (1012, (SELECT id FROM categorias WHERE nombre = 'Camisetas'), 'Polo piqué', 'Polo de algodón piqué con estampado en el pecho.', 22.50, '/img/productos/hombre/polo-pique.jpg', 'hombre', TRUE),
    -- Mujer
    (1004, (SELECT id FROM categorias WHERE nombre = 'Vestidos'), 'Vestido floral', 'Vestido midi con estampado floral.', 42.00, '/img/productos/mujer/vestido-floral.jpg', 'mujer', TRUE),
    (1013, (SELECT id FROM categorias WHERE nombre = 'Blusas'), 'Blusa de lino', 'Blusa holgada de lino con lazos en los puños.', 27.90, '/img/productos/mujer/blusa-lino.jpg', 'mujer', TRUE),
    (1014, (SELECT id FROM categorias WHERE nombre = 'Faldas'), 'Falda midi estampada', 'Falda plisada con estampado tropical.', 31.50, '/img/productos/mujer/falda-midi.jpg', 'mujer', TRUE),
    (1015, (SELECT id FROM categorias WHERE nombre = 'Pantalones'), 'Jean mom tiro alto', 'Jean de tiro alto y pierna recta.', 36.90, '/img/productos/mujer/jean-mom.jpg', 'mujer', TRUE),
    (1016, (SELECT id FROM categorias WHERE nombre = 'Chaquetas'), 'Abrigo largo', 'Abrigo cruzado de paño, largo a la rodilla.', 98.00, '/img/productos/mujer/abrigo-largo.jpg', 'mujer', TRUE),
    (1017, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Bolso de cuero', 'Bolso de mano de cuero grabado.', 64.00, '/img/productos/mujer/bolso-cuero.jpg', 'mujer', TRUE),
    (1018, (SELECT id FROM categorias WHERE nombre = 'Calzado'), 'Sandalias de tiras', 'Sandalias planas de tiras cruzadas.', 38.50, '/img/productos/mujer/sandalias-tiras.jpg', 'mujer', TRUE),
    -- Niños
    (1019, (SELECT id FROM categorias WHERE nombre = 'Camisetas'), 'Camiseta infantil estampada', 'Camiseta de algodón suave con estampado.', 9.90, '/img/productos/ninos/camiseta-infantil.jpg', 'ninos', TRUE),
    (1020, (SELECT id FROM categorias WHERE nombre = 'Pantalones'), 'Jogger infantil', 'Pantalón deportivo con puño elástico.', 16.90, '/img/productos/ninos/jogger-infantil.jpg', 'ninos', TRUE),
    (1021, (SELECT id FROM categorias WHERE nombre = 'Vestidos'), 'Vestido de niña', 'Vestido de fiesta con falda de tul.', 24.90, '/img/productos/ninos/vestido-nina.jpg', 'ninos', TRUE),
    (1022, (SELECT id FROM categorias WHERE nombre = 'Chaquetas'), 'Parka infantil', 'Parka abrigada con capucha de peluche.', 44.90, '/img/productos/ninos/parka-infantil.jpg', 'ninos', TRUE),
    (1023, (SELECT id FROM categorias WHERE nombre = 'Calzado'), 'Zapatillas infantiles', 'Zapatillas deportivas livianas con velcro.', 34.90, '/img/productos/ninos/zapatillas-infantiles.jpg', 'ninos', TRUE),
    (1024, (SELECT id FROM categorias WHERE nombre = 'Pijamas'), 'Pijama enterizo infantil', 'Enterizo de algodón con pies, para bebé.', 14.50, '/img/productos/ninos/pijama-enterizo.jpg', 'ninos', TRUE),
    -- Unisex (se muestran en Hombre y en Mujer)
    (1005, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Gorra deportiva', 'Gorra ajustable de tela respirable.', 15.00, '/img/productos/unisex/gorra-deportiva.jpg', 'unisex', TRUE),
    (1006, (SELECT id FROM categorias WHERE nombre = 'Calzado'), 'Zapatillas urbanas', 'Zapatillas blancas de suela ligera.', 79.99, '/img/productos/unisex/zapatillas-urbanas.jpg', 'unisex', TRUE),
    (1007, (SELECT id FROM categorias WHERE nombre = 'Sudaderas'), 'Hoodie gris', 'Sudadera con capucha y bolsillo canguro.', 39.90, '/img/productos/unisex/hoodie-gris.svg', 'unisex', TRUE)
-- Al repetir la carga se restauran los textos y el público de prueba.
-- La imagen se cambia solo si el producto no tiene una o tiene una de las de prueba (las fotos que
-- subiste con asignar-imagen.ps1 o subir-imagenes.ps1 se llaman producto-<id> y no se pisan).
ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre, descripcion = EXCLUDED.descripcion,
    categoria_id = EXCLUDED.categoria_id, publico = EXCLUDED.publico,
    imagen_url = CASE
        WHEN productos.imagen_url IS NULL OR productos.imagen_url !~ '/producto-[0-9]+\.' THEN EXCLUDED.imagen_url
        ELSE productos.imagen_url
    END;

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
    (1012, 1007, 'L', 'Gris', 'PRB-HOO-L-GRI'),
    -- Hombre
    (1013, 1008, 'M', 'Celeste', 'PRB-OXF-M-CEL'),
    (1014, 1008, 'L', 'Celeste', 'PRB-OXF-L-CEL'),
    (1015, 1009, 'M', 'Beige', 'PRB-CHI-M-BEI'),
    (1016, 1009, 'L', 'Beige', 'PRB-CHI-L-BEI'),
    (1017, 1010, 'UNICA', 'Café', 'PRB-ZCU-U-CAF'),
    (1018, 1011, 'M', 'Azul marino', 'PRB-BLZ-M-AZM'),
    (1019, 1011, 'L', 'Azul marino', 'PRB-BLZ-L-AZM'),
    (1020, 1012, 'M', 'Negro', 'PRB-POL-M-NEG'),
    (1021, 1012, 'L', 'Negro', 'PRB-POL-L-NEG'),
    -- Mujer
    (1022, 1013, 'S', 'Crema', 'PRB-BLU-S-CRE'),
    (1023, 1013, 'M', 'Crema', 'PRB-BLU-M-CRE'),
    (1024, 1014, 'S', 'Rosado', 'PRB-FAL-S-ROS'),
    (1025, 1014, 'M', 'Rosado', 'PRB-FAL-M-ROS'),
    (1026, 1015, 'S', 'Azul', 'PRB-JMO-S-AZU'),
    (1027, 1015, 'M', 'Azul', 'PRB-JMO-M-AZU'),
    (1028, 1016, 'M', 'Café', 'PRB-ABR-M-CAF'),
    (1029, 1017, 'UNICA', 'Café', 'PRB-BOL-U-CAF'),
    (1030, 1018, 'UNICA', 'Negro', 'PRB-SAN-U-NEG'),
    -- Niños (tallas XS y S)
    (1031, 1019, 'XS', 'Rosado', 'PRB-CIN-XS-ROS'),
    (1032, 1019, 'S', 'Rosado', 'PRB-CIN-S-ROS'),
    (1033, 1020, 'XS', 'Gris', 'PRB-JIN-XS-GRI'),
    (1034, 1020, 'S', 'Gris', 'PRB-JIN-S-GRI'),
    (1035, 1021, 'XS', 'Lila', 'PRB-VNI-XS-LIL'),
    (1036, 1021, 'S', 'Lila', 'PRB-VNI-S-LIL'),
    (1037, 1022, 'XS', 'Verde', 'PRB-PIN-XS-VER'),
    (1038, 1022, 'S', 'Verde', 'PRB-PIN-S-VER'),
    (1039, 1023, 'UNICA', 'Multicolor', 'PRB-ZIN-U-MUL'),
    (1040, 1024, 'XS', 'Menta', 'PRB-PIJ-XS-MEN')
ON CONFLICT DO NOTHING;

SELECT setval('productos_id_seq', GREATEST((SELECT MAX(id) FROM productos), 1));
SELECT setval('variantes_producto_id_seq', GREATEST((SELECT MAX(id) FROM variantes_producto), 1));

COMMIT;

SELECT p.publico, COUNT(DISTINCT p.id) AS productos, COUNT(v.id) AS variantes
FROM productos p LEFT JOIN variantes_producto v ON v.producto_id = p.id
WHERE p.id BETWEEN 1001 AND 1024 GROUP BY p.publico ORDER BY p.publico;
