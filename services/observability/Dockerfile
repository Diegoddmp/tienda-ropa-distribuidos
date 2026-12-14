FROM node:24-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY lib/ ./lib/

ENV NODE_ENV=production OBSERVABILITY_HOST=0.0.0.0
RUN mkdir -p /app/logs && chown node:node /app/logs
ENV LOG_DIR=/app/logs LOG_ROOT=/logs
USER node
EXPOSE 3004
CMD ["node", "server.js"]
