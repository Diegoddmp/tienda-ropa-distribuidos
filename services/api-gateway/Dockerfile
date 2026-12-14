FROM node:24-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY lib/ ./lib/

ENV NODE_ENV=production GATEWAY_HOST=0.0.0.0
USER node
EXPOSE 3000
CMD ["node", "server.js"]
