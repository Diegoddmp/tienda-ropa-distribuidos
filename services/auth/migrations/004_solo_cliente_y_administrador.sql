-- La tienda es en línea: el cliente compra solo y el administrador despacha.
-- Retira los roles de personal de 003. Sus cuentas no se borran: pasan a cliente y quedan
-- desactivadas; el administrador puede reactivarlas desde Usuarios.
WITH retiradas AS (
    UPDATE usuarios u
       SET rol_id = (SELECT id FROM roles WHERE nombre = 'cliente'), activo = FALSE, actualizado_en = NOW()
      FROM roles r
     WHERE r.id = u.rol_id AND r.nombre IN ('vendedor', 'bodeguero')
    RETURNING u.id, r.nombre AS rol_anterior
)
INSERT INTO auditoria_eventos (accion, entidad, entidad_id, detalles)
SELECT 'rol_retirado', 'usuario', id, jsonb_build_object('anterior', rol_anterior, 'nuevo', 'cliente', 'activo', FALSE)
FROM retiradas;

DELETE FROM roles WHERE nombre IN ('vendedor', 'bodeguero');
