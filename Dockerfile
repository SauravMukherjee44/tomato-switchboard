FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir -p data && chown -R node:node /app
USER node
RUN npm run warm
ENV HOST=0.0.0.0 PORT=4317
EXPOSE 4317
CMD ["node","server.js"]
