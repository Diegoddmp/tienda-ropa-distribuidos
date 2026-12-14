\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on

BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;

SELECT format('SELECT %L, count(*) FROM %I.%I', 'tabla ' || tablename, schemaname, tablename)
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename
\gexec

SELECT 'fk ' || rel.relname, fk.conname, pg_get_constraintdef(fk.oid)
FROM pg_constraint fk
JOIN pg_class rel ON rel.oid = fk.conrelid
JOIN pg_namespace ns ON ns.oid = rel.relnamespace
WHERE ns.nspname = 'public' AND fk.contype = 'f'
ORDER BY rel.relname, fk.conname;

SELECT format(
    'SELECT %L, last_value, is_called FROM %I.%I',
    'secuencia ' || sequencename, schemaname, sequencename
)
FROM pg_sequences
WHERE schemaname = 'public'
ORDER BY sequencename
\gexec

SELECT 'stock', id, producto_id, stock
FROM public.variantes_producto
ORDER BY id;

ROLLBACK;
