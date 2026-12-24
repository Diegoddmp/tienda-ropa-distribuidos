# Contexto de build: raíz del repositorio (ver compose.yaml), para incluir packages/shared.
FROM node:24-bookworm-slim
WORKDIR /app

# 1) Librería común @tienda/shared con sus dependencias
COPY packages/shared/package.json packages/shared/package-lock.json packages/shared/
RUN npm ci --omit=dev --prefix packages/shared
COPY packages/shared/index.js packages/shared/
COPY packages/shared/src/ packages/shared/src/

# 2) Dependencias del servicio (enlaza @tienda/shared desde ../../packages/shared)
COPY services/observability/package.json services/observability/package-lock.json services/observability/
RUN npm ci --omit=dev --prefix services/observability

# 3) Código del servicio
COPY services/observability/server.js services/observability/
COPY services/observability/src/ services/observability/src/

WORKDIR /app/services/observability
ENV NODE_ENV=production OBSERVABILITY_HOST=0.0.0.0
RUN mkdir -p /app/logs && chown node:node /app/logs
ENV LOG_DIR=/app/logs LOG_ROOT=/logs
USER node
EXPOSE 3004
CMD ["node", "server.js"]
