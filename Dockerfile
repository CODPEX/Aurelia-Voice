FROM node:22-bookworm-slim AS deps

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:22-bookworm-slim

ARG VERSION=2.0.0
ARG VCS_REF=unknown
ARG BUILD_DATE=unknown
LABEL org.opencontainers.image.title="Aurelia Voice" \
      org.opencontainers.image.description="家庭语音智能中枢 · 让小爱音箱接入 DeepSeek，流式生成、按句播报" \
      org.opencontainers.image.url="https://github.com/CODPEX/Aurelia-Voice" \
      org.opencontainers.image.source="https://github.com/CODPEX/Aurelia-Voice" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.created="${BUILD_DATE}" \
      org.opencontainers.image.licenses="GPL-3.0-only" \
      org.opencontainers.image.authors="CODPEX"

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    DATA_DIR=/app/data \
    TZ=Asia/Shanghai

WORKDIR /app

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node LICENSE ./LICENSE
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public
# Seed the data directory through the builder so a fresh named volume inherits
# node ownership without a recursive chown on the NAS filesystem.
COPY --chown=node:node container-data/ /app/data/

USER node

EXPOSE 8787
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8787/healthz').then((response) => { if (!response.ok) process.exit(1); }).catch(() => process.exit(1));"]

CMD ["node", "src/server.js"]
