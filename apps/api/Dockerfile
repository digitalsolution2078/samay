# Build from the repository root: docker build -f apps/api/Dockerfile -t samay-api .
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
# Optional extra CA for builds behind a TLS-inspecting proxy: docker build --secret id=extra_ca,src=ca.pem …
# (not needed on a normal server; never stored in the image)
RUN --mount=type=secret,id=extra_ca,required=false NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca corepack prepare pnpm@10.28.0 --activate && \
    NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca pnpm install --frozen-lockfile --filter @samay/api...
COPY packages/core packages/core
COPY apps/api apps/api
RUN pnpm --filter @samay/api build && pnpm deploy --filter @samay/api --prod --legacy /out

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/apps/api/migrations ./migrations
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]
