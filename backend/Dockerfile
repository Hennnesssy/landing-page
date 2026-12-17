# syntax=docker/dockerfile:1
FROM node:22-alpine AS base
WORKDIR /app

# ---- all dependencies (incl. dev) + toolchain in case better-sqlite3 has no prebuilt binary
FROM base AS deps
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci

# ---- local development with hot reload (used by docker-compose.override.yml)
FROM deps AS dev
ENV NODE_ENV=development
COPY . .
CMD ["npx", "tsx", "watch", "src/main.ts"]

# ---- compile TypeScript
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- production dependencies only
FROM base AS prod-deps
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---- runtime: no compiler, no dev deps, non-root
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY drizzle ./drizzle
# /app/data is the mount point of the SQLite volume
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "dist/main.js"]
