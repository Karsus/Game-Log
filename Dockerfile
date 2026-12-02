FROM node:24-bookworm-slim AS client-build
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/package.json
COPY server/package.json server/package.json
RUN npm ci --workspace=@game-log/client --include=dev --no-audit --no-fund
COPY client/ client/
COPY shared/ shared/
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/package.json
COPY server/package.json server/package.json
RUN npm ci --workspace=@game-log/server --omit=dev --no-audit --no-fund
COPY server/ server/
COPY shared/ shared/
COPY --from=client-build /app/client/dist/ client/dist/
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4050
USER node
EXPOSE 4050
CMD ["node", "server/server.js"]
