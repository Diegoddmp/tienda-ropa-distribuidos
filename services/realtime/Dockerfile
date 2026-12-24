# Contexto de build: raíz del repositorio (ver compose.yaml), para incluir packages/shared.
FROM node:24-bookworm-slim
WORKDIR /app

# 1) Librería común @tienda/shared con sus dependencias
COPY packages/shared/package.json packages/shared/package-lock.json packages/shared/
RUN npm ci --omit=dev --prefix packages/shared
COPY packages/shared/index.js packages/shared/
COPY packages/shared/src/ packages/shared/src/

# 2) Dependencias del servicio (enlaza @tienda/shared desde ../../packages/shared)
COPY services/realtime/package.json services/realtime/package-lock.json services/realtime/
RUN npm ci --omit=dev --prefix services/realtime

# 3) Código del servicio
COPY services/realtime/server.js services/realtime/
COPY services/realtime/src/ services/realtime/src/

WORKDIR /app/services/realtime
ENV NODE_ENV=production REALTIME_HOST=0.0.0.0
RUN mkdir -p /app/logs && chown node:node /app/logs
ENV LOG_DIR=/app/logs
USER node
EXPOSE 3005
CMD ["node", "server.js"]
