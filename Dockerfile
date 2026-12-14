# syntax=docker/dockerfile:1

# ---- Build: web UI + a single-file server bundle ----
# Plain JavaScript output, the same for every CPU: built natively even for an arm64 image.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# ---- Runtime: Node + libvips + ffmpeg, no node_modules, no compilers ----
FROM alpine:3.24
RUN apk add --no-cache nodejs vips-tools vips-heif ffmpeg \
    && adduser -D -u 1000 app
WORKDIR /app
COPY --from=build /app/dist ./dist

ENV NODE_ENV=production \
    FILES_ROOT=/files \
    CACHE_ROOT=/cache \
    DATA_ROOT=/data \
    WEB_ROOT=/app/dist/web \
    PORT=3000 \
    SETUP_CODE=auto
USER app
EXPOSE 3000
CMD ["node", "dist/server.js"]
