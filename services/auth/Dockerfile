# Contexto de build: raíz del repositorio (ver compose.yaml), para incluir packages/shared.
FROM node:24-bookworm-slim
WORKDIR /app

# 1) Librería común @tienda/shared con sus dependencias
COPY packages/shared/package.json packages/shared/package-lock.json packages/shared/
RUN npm ci --omit=dev --prefix packages/shared
COPY packages/shared/index.js packages/shared/
COPY packages/shared/src/ packages/shared/src/

# 2) Dependencias del servicio (enlaza @tienda/shared desde ../../packages/shared)
COPY services/auth/package.json services/auth/package-lock.json services/auth/
RUN npm ci --omit=dev --prefix services/auth

# 3) Código del servicio (scripts/: crear-admin.cjs se ejecuta dentro del contenedor)
COPY services/auth/server.js services/auth/
COPY services/auth/src/ services/auth/src/
COPY services/auth/migrations/ services/auth/migrations/
COPY services/auth/scripts/ services/auth/scripts/

WORKDIR /app/services/auth
ENV NODE_ENV=production AUTH_HOST=0.0.0.0
RUN mkdir -p /app/logs && chown node:node /app/logs
ENV LOG_DIR=/app/logs
USER node
EXPOSE 3001
CMD ["node", "server.js"]
