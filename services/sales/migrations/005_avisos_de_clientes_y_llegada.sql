-- Avisos también para los clientes (usuario_id con valor) y registro de la llegada del repartidor.
CREATE INDEX IF NOT EXISTS idx_notificaciones_usuario ON notificaciones(usuario_id, id DESC);
ALTER TABLE entregas ADD COLUMN IF NOT EXISTS llego_en TIMESTAMPTZ;
