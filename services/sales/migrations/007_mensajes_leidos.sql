-- El chat es entre el cliente y la tienda: se guarda cuándo se leyó cada mensaje («Visto»).
ALTER TABLE mensajes_pedido ADD COLUMN IF NOT EXISTS leido_en TIMESTAMPTZ;
-- Lo anterior a este cambio no cuenta como pendiente de leer.
UPDATE mensajes_pedido SET leido_en = creado_en WHERE leido_en IS NULL;
