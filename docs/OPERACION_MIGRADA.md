# Operación local de la tienda migrada

La copia restaurada usa el proyecto `tienda-ropa-migrada` y el volumen `tienda-ropa-migrada_postgres_data`. El proyecto previo `tienda-ropa` queda detenido con su volumen `tienda-ropa_postgres_data`. Ambos proyectos publican los mismos puertos locales y se ejecutan por turnos.

## Arrancar la tienda restaurada

Ejecuta desde la raíz del repositorio en la máquina con el volumen restaurado. Usa el `.env` local que se empleó al inicializar la copia.

```powershell
docker volume inspect tienda-ropa-migrada_postgres_data --format '{{.Name}}'
if ($LASTEXITCODE -ne 0) { throw 'No existe el volumen restaurado en este motor Docker.' }

docker compose -p tienda-ropa -f compose.yaml stop
if ($LASTEXITCODE -ne 0) { throw 'No se pudo detener el entorno anterior.' }

docker compose -p tienda-ropa-migrada -f compose.yaml -f compose.restore.yaml up -d --wait
if ($LASTEXITCODE -ne 0) { throw 'El entorno migrado no quedó listo.' }

Invoke-RestMethod 'http://localhost:3000/health/ready'
```

Abre `http://localhost:5173`. Para detener la tienda migrada y conservar su volumen:

```powershell
docker compose -p tienda-ropa-migrada -f compose.yaml -f compose.restore.yaml stop
```

## Revertir al volumen de Compose anterior

Este cambio reactiva la base del proyecto anterior tal como quedó al detenerlo. Si ya hubo compras o ajustes en la copia migrada, pon en pausa las escrituras y respalda esa copia antes de volver al entorno anterior. Cada volumen conserva únicamente las escrituras recibidas por su propio proyecto.

```powershell
docker volume inspect tienda-ropa_postgres_data --format '{{.Name}}'
if ($LASTEXITCODE -ne 0) { throw 'No existe el volumen anterior en este motor Docker.' }

docker compose -p tienda-ropa-migrada -f compose.yaml -f compose.restore.yaml stop
if ($LASTEXITCODE -ne 0) { throw 'No se pudo detener el entorno migrado.' }

docker compose -p tienda-ropa -f compose.yaml up -d --wait
if ($LASTEXITCODE -ne 0) { throw 'El entorno anterior no quedó listo.' }

Invoke-RestMethod 'http://localhost:3000/health/ready'
```

El PostgreSQL original de Windows conserva la base de origen. El volumen anterior de Compose corresponde al entorno de desarrollo previo a la migración.
