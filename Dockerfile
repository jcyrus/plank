FROM node:24-alpine AS source
WORKDIR /app
# Shared, so the unprivileged user reuses the pnpm downloaded at build time.
ENV COREPACK_HOME=/opt/corepack
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile && chmod -R a+rX /opt/corepack
COPY . .

# One-off commands that need the owner credential: `pnpm db:migrate` and `pnpm plank:bootstrap`.
FROM source AS tools
USER node
CMD ["pnpm", "db:migrate"]

FROM source AS build
RUN BUILD_STANDALONE=1 pnpm build

FROM node:24-alpine AS app
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO /dev/null http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server.js"]
