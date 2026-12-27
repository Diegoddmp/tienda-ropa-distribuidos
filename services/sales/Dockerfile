# Contexto de build: raíz del repositorio (ver compose.yaml), para incluir packages/shared.
FROM node:24-bookworm-slim
WORKDIR /app

# 1) Librería común @tienda/shared con sus dependencias
COPY packages/shared/package.json packages/shared/package-lock.json packages/shared/
RUN npm ci --omit=dev --prefix packages/shared
COPY packages/shared/index.js packages/shared/
COPY packages/shared/src/ packages/shared/src/

# 2) Dependencias del servicio (enlaza @tienda/shared desde ../../packages/shared)
COPY services/sales/package.json services/sales/package-lock.json services/sales/
RUN npm ci --omit=dev --prefix services/sales

# 3) Código del servicio
COPY services/sales/server.js services/sales/
COPY services/sales/src/ services/sales/src/
COPY services/sales/migrations/ services/sales/migrations/
# Red de calles de Quito (OpenStreetMap) para el camino más corto con Dijkstra.
COPY services/sales/data/ services/sales/data/

WORKDIR /app/services/sales
ENV NODE_ENV=production SALES_HOST=0.0.0.0
RUN mkdir -p /app/logs && chown node:node /app/logs
ENV LOG_DIR=/app/logs
USER node
EXPOSE 3003
CMD ["node", "server.js"]
