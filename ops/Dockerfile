# Supply an approved Node 26+ Linux image pinned by sha256 digest. No floating default.
ARG NODE_IMAGE
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY public ./public
COPY docs/help.md ./docs/help.md
COPY docs/contracts/dual-mode.examples.json ./docs/contracts/dual-mode.examples.json
COPY shared ./shared
COPY server ./server
COPY scripts ./scripts
COPY tests ./tests
COPY ops/agent-verifier.ts ops/blame-worker.ts ops/runtime-policy.ts ./ops/
COPY playwright.config.ts playwright.live.config.ts ./
RUN npm run build

FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4181
COPY --from=build --chown=1000:1000 /app/node_modules ./node_modules
COPY --from=build --chown=1000:1000 /app/dist ./dist
COPY --from=build --chown=1000:1000 /app/docs/help.md ./docs/help.md
COPY --from=build --chown=1000:1000 /app/server ./server
COPY --from=build --chown=1000:1000 /app/shared ./shared
COPY --from=build --chown=1000:1000 /app/scripts ./scripts
COPY --from=build --chown=1000:1000 /app/ops ./ops
COPY --from=build --chown=1000:1000 /app/package.json ./package.json
USER 1000:1000
EXPOSE 4181
HEALTHCHECK --interval=30s --timeout=4s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:4181/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "--import", "tsx", "server/index.ts"]
