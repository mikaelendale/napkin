# Napkin on Cloud Run: the built app and its API from one Node server (server/index.ts).
FROM node:26-slim
WORKDIR /app
RUN npm install -g pnpm@12.18.0 && npm cache clean --force
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["node", "--import", "tsx", "server/index.ts"]
