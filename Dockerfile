# One small container: the Hono server plus the built web app. Runs on Cloud Run.
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
RUN pnpm install --frozen-lockfile
COPY packages packages
RUN pnpm build
# Production dependencies of the server only, in a self-contained folder.
RUN pnpm --filter @onsite/server deploy --prod --legacy /out \
 && cp -r packages/web/dist /out/web

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production WEB_DIST=/app/web PORT=8080
COPY --from=build /out/node_modules node_modules
COPY --from=build /out/package.json package.json
COPY --from=build /out/dist dist
COPY --from=build /out/web web
# The photos of the sample visit and the demo visit, read from disk when one of them is created.
COPY --from=build /app/packages/server/assets assets
USER node
EXPOSE 8080
# Source maps turn the stack traces in the logs back into TypeScript files and lines.
CMD ["node", "--enable-source-maps", "dist/index.js"]
