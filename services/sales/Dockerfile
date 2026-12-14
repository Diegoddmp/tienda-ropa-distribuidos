FROM node:24-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY lib/ ./lib/
COPY config/ ./config/
COPY routes/ ./routes/
COPY migrations/ ./migrations/
COPY sockets/ ./sockets/

ENV NODE_ENV=production SALES_HOST=0.0.0.0
RUN mkdir -p /app/logs && chown node:node /app/logs
ENV LOG_DIR=/app/logs
USER node
EXPOSE 3003
CMD ["node", "server.js"]
