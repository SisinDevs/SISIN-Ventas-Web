FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=8282

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates tini \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /app/storage \
    && chown -R node:node /app

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev && npm cache clean --force

COPY --chown=node:node . .

USER node
EXPOSE 8282

HEALTHCHECK --interval=15s --timeout=5s --retries=8 --start-period=20s \
    CMD node -e "fetch('http://127.0.0.1:8282/api/session').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["tini", "--"]
CMD ["node", "server.js"]
