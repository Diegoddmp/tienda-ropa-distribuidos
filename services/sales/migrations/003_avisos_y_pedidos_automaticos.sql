-- Avisos para la administración: usan la tabla notificaciones con usuario_id nulo.
-- Se guardan en la misma transacción de la compra: si el administrador no está conectado, los ve al entrar.
ALTER TABLE notificaciones ALTER COLUMN usuario_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notificaciones_administracion
    ON notificaciones(id DESC) WHERE usuario_id IS NULL;
