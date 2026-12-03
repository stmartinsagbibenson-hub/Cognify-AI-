FROM node:22-bookworm-slim AS build

WORKDIR /app
COPY api/package*.json ./api/
COPY web/package*.json ./web/
RUN npm ci --prefix api && npm ci --prefix web

# Build only the React/Fastify workspaces; legacy root app and server files are not copied.
COPY api ./api
COPY web ./web
RUN npm run build --prefix api \
    && npm run build --prefix web \
    && npm prune --omit=dev --prefix api

FROM node:22-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    TRUST_PROXY=false \
    COOKIE_SECURE=true \
    DATABASE_PATH=/app/data/cognify.sqlite

COPY --from=build --chown=node:node /app/api/package.json ./api/package.json
COPY --from=build --chown=node:node /app/api/node_modules ./api/node_modules
COPY --from=build --chown=node:node /app/api/dist ./api/dist
COPY --from=build --chown=node:node /app/web/dist ./web/dist
RUN mkdir -p /app/data && chown node:node /app/data

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "api/dist/server.js"]
