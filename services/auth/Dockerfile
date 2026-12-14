FROM node:24-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY lib/ ./lib/
COPY config/ ./config/
COPY routes/ ./routes/
COPY migrations/ ./migrations/
COPY scripts/ ./scripts/

ENV NODE_ENV=production AUTH_HOST=0.0.0.0
RUN mkdir -p /app/logs && chown node:node /app/logs
ENV LOG_DIR=/app/logs
USER node
EXPOSE 3001
CMD ["node", "server.js"]
