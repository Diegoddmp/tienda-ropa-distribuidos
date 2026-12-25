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

-- Ampliación del catálogo. Ids desde 2001 para no chocar con productos creados desde el panel.
INSERT INTO productos (id, categoria_id, nombre, descripcion, precio, imagen_url, publico, activo)
VALUES
    -- Hombre
    (2001, (SELECT id FROM categorias WHERE nombre = 'Camisas'), 'Camisa a cuadros', 'Camisa de manga larga a cuadros, corte regular.', 28.90, '/img/productos/hombre/camisa-cuadros.jpg', 'hombre', TRUE),
    (2002, (SELECT id FROM categorias WHERE nombre = 'Pantalones'), 'Bermuda cargo', 'Bermuda de algodón con bolsillos laterales.', 24.90, '/img/productos/hombre/bermuda-cargo.jpg', 'hombre', TRUE),
    (2003, (SELECT id FROM categorias WHERE nombre = 'Chaquetas'), 'Chaqueta de cuero', 'Chaqueta de cuero con cierre y bolsillos frontales.', 119.00, '/img/productos/hombre/chaqueta-cuero.jpg', 'hombre', TRUE),
    (2004, (SELECT id FROM categorias WHERE nombre = 'Calzado'), 'Botas de cordones', 'Botas altas de cuero con suela gruesa.', 94.50, '/img/productos/hombre/botas-cordones.jpg', 'hombre', TRUE),
    (2005, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Corbata azul', 'Corbata de rayas finas para traje.', 18.00, '/img/productos/hombre/corbata-azul.jpg', 'hombre', TRUE),
    (2006, (SELECT id FROM categorias WHERE nombre = 'Sudaderas'), 'Suéter nórdico', 'Suéter de punto con diseño nórdico y cuello alto.', 54.90, '/img/productos/hombre/sueter-nordico.jpg', 'hombre', TRUE),
    (2007, (SELECT id FROM categorias WHERE nombre = 'Chaquetas'), 'Chaqueta denim', 'Chaqueta de jean clásica con botones metálicos.', 49.90, '/img/productos/hombre/chaqueta-denim.jpg', 'hombre', TRUE),
    (2008, (SELECT id FROM categorias WHERE nombre = 'Camisetas'), 'Polo a rayas', 'Polo de manga corta con rayas horizontales.', 21.90, '/img/productos/hombre/polo-rayas.jpg', 'hombre', TRUE),
    (2009, (SELECT id FROM categorias WHERE nombre = 'Ropa deportiva'), 'Chaqueta deportiva', 'Chaqueta cortaviento con cierre completo.', 46.00, '/img/productos/hombre/chaqueta-deportiva.jpg', 'hombre', TRUE),
    (2010, (SELECT id FROM categorias WHERE nombre = 'Ropa deportiva'), 'Pantalón de entrenamiento', 'Pantalón deportivo ajustado, tela elástica.', 33.50, '/img/productos/hombre/pantalon-entrenamiento.jpg', 'hombre', TRUE),
    (2011, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Cinturón de cuero', 'Cinturón con hebilla metálica grabada.', 22.00, '/img/productos/hombre/cinturon-cuero.jpg', 'hombre', TRUE),
    -- Mujer
    (2012, (SELECT id FROM categorias WHERE nombre = 'Vestidos'), 'Vestido negro de fiesta', 'Vestido sin tirantes con falda de volantes.', 79.00, '/img/productos/mujer/vestido-negro.jpg', 'mujer', TRUE),
    (2013, (SELECT id FROM categorias WHERE nombre = 'Blusas'), 'Blusa blanca clásica', 'Blusa de manga larga con botones y cuello.', 29.50, '/img/productos/mujer/blusa-blanca.jpg', 'mujer', TRUE),
    (2014, (SELECT id FROM categorias WHERE nombre = 'Blusas'), 'Blusa bordada', 'Blusa de manga corta con bordado de flores.', 32.00, '/img/productos/mujer/blusa-bordada.jpg', 'mujer', TRUE),
    (2015, (SELECT id FROM categorias WHERE nombre = 'Blusas'), 'Blusa estampada verde', 'Blusa de manga larga con estampado en tonos verdes.', 30.90, '/img/productos/mujer/blusa-hojas.jpg', 'mujer', TRUE),
    (2016, (SELECT id FROM categorias WHERE nombre = 'Faldas'), 'Falda denim', 'Falda de jean a la rodilla.', 27.50, '/img/productos/mujer/falda-denim.jpg', 'mujer', TRUE),
    (2017, (SELECT id FROM categorias WHERE nombre = 'Calzado'), 'Botines con hebilla', 'Botines de cordones y hebilla con tacón medio.', 68.00, '/img/productos/mujer/botines-hebilla.jpg', 'mujer', TRUE),
    (2018, (SELECT id FROM categorias WHERE nombre = 'Calzado'), 'Tacones con lazo', 'Tacones de punta abierta con lazo decorativo.', 57.90, '/img/productos/mujer/tacones-lazo.jpg', 'mujer', TRUE),
    (2019, (SELECT id FROM categorias WHERE nombre = 'Sudaderas'), 'Cárdigan rojo', 'Cárdigan de punto acanalado con botones.', 38.90, '/img/productos/mujer/cardigan-rojo.jpg', 'mujer', TRUE),
    (2020, (SELECT id FROM categorias WHERE nombre = 'Chaquetas'), 'Chaqueta motera clara', 'Chaqueta entallada con cierre lateral.', 88.00, '/img/productos/mujer/chaqueta-motera.jpg', 'mujer', TRUE),
    (2021, (SELECT id FROM categorias WHERE nombre = 'Pijamas'), 'Bata de descanso', 'Bata suave con cinturón y bolsillos.', 35.00, '/img/productos/mujer/bata-lila.jpg', 'mujer', TRUE),
    (2022, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Bolso tote de cuero', 'Bolso amplio de cuero con asas largas.', 72.00, '/img/productos/mujer/bolso-tote.jpg', 'mujer', TRUE),
    (2023, (SELECT id FROM categorias WHERE nombre = 'Ropa deportiva'), 'Conjunto deportivo', 'Top sin mangas y leggings para entrenar.', 42.90, '/img/productos/mujer/conjunto-deportivo.jpg', 'mujer', TRUE),
    -- Niños
    (2024, (SELECT id FROM categorias WHERE nombre = 'Sudaderas'), 'Suéter infantil', 'Suéter de punto con cuello decorado.', 22.90, '/img/productos/ninos/sueter-infantil.jpg', 'ninos', TRUE),
    (2025, (SELECT id FROM categorias WHERE nombre = 'Vestidos'), 'Vestido celeste de bebé', 'Vestido sin mangas con cuello blanco.', 18.90, '/img/productos/ninos/vestido-celeste.jpg', 'ninos', TRUE),
    (2026, (SELECT id FROM categorias WHERE nombre = 'Calzado'), 'Zapatitos rojos', 'Zapatitos de tela con correa para bebé.', 15.90, '/img/productos/ninos/zapatitos-rojos.jpg', 'ninos', TRUE),
    (2027, (SELECT id FROM categorias WHERE nombre = 'Calzado'), 'Zapatos con flores', 'Zapatos con correa y flores decorativas.', 26.50, '/img/productos/ninos/zapatos-flores.jpg', 'ninos', TRUE),
    (2028, (SELECT id FROM categorias WHERE nombre = 'Camisas'), 'Camisa a cuadros infantil', 'Camisa de manga corta a cuadros.', 14.90, '/img/productos/ninos/camisa-cuadros-infantil.jpg', 'ninos', TRUE),
    (2029, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Gorro con pompón', 'Gorro tejido a mano con pompón.', 11.90, '/img/productos/ninos/gorro-pompon.jpg', 'ninos', TRUE),
    (2030, (SELECT id FROM categorias WHERE nombre = 'Pijamas'), 'Pijama de bebé', 'Pijama de dos piezas con pies, tela suave.', 16.50, '/img/productos/ninos/pijama-bebe.jpg', 'ninos', TRUE),
    -- Unisex
    (2031, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Mochila urbana', 'Mochila liviana con correas acolchadas.', 44.00, '/img/productos/unisex/mochila-negra.jpg', 'unisex', TRUE),
    (2032, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Gafas de sol redondas', 'Gafas de marco metálico y lente oscuro.', 19.90, '/img/productos/unisex/gafas-redondas.jpg', 'unisex', TRUE),
    (2033, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Bufanda azul', 'Bufanda tejida, larga y liviana.', 17.50, '/img/productos/unisex/bufanda-azul.jpg', 'unisex', TRUE),
    (2034, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Guantes de cuero', 'Guantes de cuero con forro interior.', 25.90, '/img/productos/unisex/guantes-cuero.jpg', 'unisex', TRUE),
    (2035, (SELECT id FROM categorias WHERE nombre = 'Ropa deportiva'), 'Zapatillas para correr', 'Zapatillas livianas con suela amortiguada.', 64.90, '/img/productos/unisex/zapatillas-running.jpg', 'unisex', TRUE),
    (2036, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Sombrero de paja', 'Sombrero de ala corta con cinta negra.', 28.00, '/img/productos/unisex/sombrero-paja.jpg', 'unisex', TRUE),
    (2037, (SELECT id FROM categorias WHERE nombre = 'Accesorios'), 'Gorro de lana', 'Gorro tejido con franja decorada.', 13.50, '/img/productos/unisex/gorro-lana.jpg', 'unisex', TRUE),
    (2038, (SELECT id FROM categorias WHERE nombre = 'Camisetas'), 'Camiseta gráfica', 'Camiseta de algodón con estampado frontal.', 16.90, '/img/productos/unisex/camiseta-grafica.jpg', 'unisex', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO variantes_producto (id, producto_id, talla, color, sku)
VALUES
    (2001, 2001, 'S', 'Azul', 'PRB-2001-S'),
    (2002, 2001, 'M', 'Azul', 'PRB-2001-M'),
    (2003, 2001, 'L', 'Azul', 'PRB-2001-L'),
    (2004, 2002, 'M', 'Mostaza', 'PRB-2002-M'),
    (2005, 2002, 'L', 'Mostaza', 'PRB-2002-L'),
    (2006, 2003, 'M', 'Café', 'PRB-2003-M'),
    (2007, 2003, 'L', 'Café', 'PRB-2003-L'),
    (2008, 2004, 'UNICA', 'Burdeos', 'PRB-2004-UNICA'),
    (2009, 2005, 'UNICA', 'Azul', 'PRB-2005-UNICA'),
    (2010, 2006, 'M', 'Azul marino', 'PRB-2006-M'),
    (2011, 2006, 'L', 'Azul marino', 'PRB-2006-L'),
    (2012, 2007, 'M', 'Azul', 'PRB-2007-M'),
    (2013, 2007, 'L', 'Azul', 'PRB-2007-L'),
    (2014, 2008, 'S', 'Rojo', 'PRB-2008-S'),
    (2015, 2008, 'M', 'Rojo', 'PRB-2008-M'),
    (2016, 2009, 'M', 'Rojo', 'PRB-2009-M'),
    (2017, 2009, 'L', 'Rojo', 'PRB-2009-L'),
    (2018, 2010, 'S', 'Negro', 'PRB-2010-S'),
    (2019, 2010, 'M', 'Negro', 'PRB-2010-M'),
    (2020, 2010, 'L', 'Negro', 'PRB-2010-L'),
    (2021, 2011, 'UNICA', 'Negro', 'PRB-2011-UNICA'),
    (2022, 2012, 'S', 'Negro', 'PRB-2012-S'),
    (2023, 2012, 'M', 'Negro', 'PRB-2012-M'),
    (2024, 2013, 'S', 'Blanco', 'PRB-2013-S'),
    (2025, 2013, 'M', 'Blanco', 'PRB-2013-M'),
    (2026, 2013, 'L', 'Blanco', 'PRB-2013-L'),
    (2027, 2014, 'S', 'Blanco', 'PRB-2014-S'),
    (2028, 2014, 'M', 'Blanco', 'PRB-2014-M'),
    (2029, 2015, 'S', 'Verde', 'PRB-2015-S'),
    (2030, 2015, 'M', 'Verde', 'PRB-2015-M'),
    (2031, 2016, 'S', 'Azul', 'PRB-2016-S'),
    (2032, 2016, 'M', 'Azul', 'PRB-2016-M'),
    (2033, 2017, 'UNICA', 'Negro', 'PRB-2017-UNICA'),
    (2034, 2018, 'UNICA', 'Bronce', 'PRB-2018-UNICA'),
    (2035, 2019, 'S', 'Rojo', 'PRB-2019-S'),
    (2036, 2019, 'M', 'Rojo', 'PRB-2019-M'),
    (2037, 2020, 'S', 'Crema', 'PRB-2020-S'),
    (2038, 2020, 'M', 'Crema', 'PRB-2020-M'),
    (2039, 2021, 'S', 'Lila', 'PRB-2021-S'),
    (2040, 2021, 'M', 'Lila', 'PRB-2021-M'),
    (2041, 2022, 'UNICA', 'Camel', 'PRB-2022-UNICA'),
    (2042, 2023, 'S', 'Azul marino', 'PRB-2023-S'),
    (2043, 2023, 'M', 'Azul marino', 'PRB-2023-M'),
    (2044, 2024, 'XS', 'Gris', 'PRB-2024-XS'),
    (2045, 2024, 'S', 'Gris', 'PRB-2024-S'),
    (2046, 2025, 'XS', 'Celeste', 'PRB-2025-XS'),
    (2047, 2026, 'UNICA', 'Rojo', 'PRB-2026-UNICA'),
    (2048, 2027, 'UNICA', 'Rojo', 'PRB-2027-UNICA'),
    (2049, 2028, 'XS', 'Multicolor', 'PRB-2028-XS'),
    (2050, 2028, 'S', 'Multicolor', 'PRB-2028-S'),
    (2051, 2029, 'UNICA', 'Fucsia', 'PRB-2029-UNICA'),
    (2052, 2030, 'XS', 'Multicolor', 'PRB-2030-XS'),
    (2053, 2031, 'UNICA', 'Negro', 'PRB-2031-UNICA'),
    (2054, 2032, 'UNICA', 'Negro', 'PRB-2032-UNICA'),
    (2055, 2033, 'UNICA', 'Azul', 'PRB-2033-UNICA'),
    (2056, 2034, 'UNICA', 'Café', 'PRB-2034-UNICA'),
    (2057, 2035, 'UNICA', 'Negro', 'PRB-2035-UNICA'),
    (2058, 2036, 'UNICA', 'Beige', 'PRB-2036-UNICA'),
    (2059, 2037, 'UNICA', 'Gris', 'PRB-2037-UNICA'),
    (2060, 2038, 'S', 'Blanco', 'PRB-2038-S'),
    (2061, 2038, 'M', 'Blanco', 'PRB-2038-M'),
    (2062, 2038, 'L', 'Blanco', 'PRB-2038-L')
ON CONFLICT DO NOTHING;

SELECT setval('productos_id_seq', GREATEST((SELECT MAX(id) FROM productos), 1));
SELECT setval('variantes_producto_id_seq', GREATEST((SELECT MAX(id) FROM variantes_producto), 1));

COMMIT;

SELECT p.publico, COUNT(DISTINCT p.id) AS productos, COUNT(v.id) AS variantes
FROM productos p LEFT JOIN variantes_producto v ON v.producto_id = p.id
WHERE p.id BETWEEN 1001 AND 1024 OR p.id BETWEEN 2001 AND 2038 GROUP BY p.publico ORDER BY p.publico;
