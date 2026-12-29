FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY package*.json prisma.config.ts ./
COPY prisma/ ./prisma/
COPY src/config.ts ./src/
# postinstall generates the Linux Prisma client before TypeScript compilation.
RUN npm ci --no-audit --no-fund
COPY tsconfig*.json ./
COPY src/ ./src/
RUN npm run build

FROM build AS tests
RUN mkdir -p node_modules/.vite && chown node:node node_modules/.vite
COPY tests/ ./tests/
COPY scripts/ ./scripts/
COPY views/ ./views/
COPY public/ ./public/
COPY docker/test.sh ./docker/test.sh
ENV NODE_ENV=test CHECKPOINT_DISABLE=1
USER node
CMD ["/bin/sh", "docker/test.sh"]

FROM build AS production-deps
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production \
    PATH="/app/node_modules/.bin:${PATH}" \
    CHECKPOINT_DISABLE=1
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Prisma CLI and the existing TypeScript seed use these sources.
COPY --from=build /app/src/config.ts ./src/
COPY --from=build /app/src/generated ./src/generated
COPY --from=build /app/src/shared/db ./src/shared/db
COPY --from=build /app/src/shared/logging ./src/shared/logging
COPY package.json prisma.config.ts tsconfig.json ./
COPY prisma/ ./prisma/
COPY public/ ./public/
COPY views/ ./views/
COPY docker/app.sh ./docker/app.sh
RUN mkdir logs && chown node:node logs
USER node
EXPOSE 8080
ENTRYPOINT ["/bin/sh", "docker/app.sh"]
CMD ["node", "dist/server.js"]
