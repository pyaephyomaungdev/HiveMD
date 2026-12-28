FROM node:26-alpine AS builder
WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/mcp-server/package.json packages/mcp-server/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/

RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps ./apps
COPY templates ./templates

RUN pnpm build

FROM node:26-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app /app
RUN mkdir -p /data/vault && chown -R node:node /data/vault

USER node
EXPOSE 4310
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || process.env.HIVEMD_API_PORT || process.env.HIVEMARK_API_PORT || 4310) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
# Defaults live here, not in ENV, so an older `-e HIVEMARK_*` override still wins.
CMD ["sh", "-c", "export HIVEMD_API_HOST=\"${HIVEMD_API_HOST:-${HIVEMARK_API_HOST:-0.0.0.0}}\" HIVEMD_API_PORT=\"${HIVEMD_API_PORT:-${HIVEMARK_API_PORT:-4310}}\" HIVEMD_VAULT_PATH=\"${HIVEMD_VAULT_PATH:-${HIVEMARK_VAULT_PATH:-/data/vault}}\"; exec node apps/api/dist/main.js"]
