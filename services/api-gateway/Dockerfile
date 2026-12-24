# Contexto de build: raíz del repositorio (ver compose.yaml), para incluir packages/shared.
FROM node:24-bookworm-slim
WORKDIR /app

# 1) Librería común @tienda/shared con sus dependencias
COPY packages/shared/package.json packages/shared/package-lock.json packages/shared/
RUN npm ci --omit=dev --prefix packages/shared
COPY packages/shared/index.js packages/shared/
COPY packages/shared/src/ packages/shared/src/

# 2) Dependencias del Gateway
COPY services/api-gateway/package.json services/api-gateway/package-lock.json services/api-gateway/
RUN npm ci --omit=dev --prefix services/api-gateway

# 3) Código
COPY services/api-gateway/server.js services/api-gateway/
COPY services/api-gateway/src/ services/api-gateway/src/

WORKDIR /app/services/api-gateway
ENV NODE_ENV=production GATEWAY_HOST=0.0.0.0
RUN mkdir -p /app/logs && chown node:node /app/logs
ENV LOG_DIR=/app/logs
USER node
EXPOSE 3000
CMD ["node", "server.js"]
