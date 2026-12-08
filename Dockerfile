# ICEBAILIBRARY 应用镜像（web + worker 共用；原 CompletePrompt）
# 方案 A：本机构建（Docker Desktop），产物 docker save 后上传服务器 docker load。
# 构建（在项目根执行）：
#   docker build --secret id=buildenv,src=tmp/buildenv -t icebailibrary:1.0.128 .
#   （buildenv 里 DATABASE_URL 指 host.docker.internal:5433，供 sitemap 构建期预渲染）
# 运行（服务器，Linux --network host 直连本机 PG/Redis）：见 tmp/docker-run.sh
# 说明：镜像内不包含 .env/.env.local（.dockerignore 排除），运行期通过 --env-file 注入；
#      uploads/tmp/site-assets 走 bind mount；构建期 secret 不落镜像层。
#      首版保留完整生产 node_modules（不启用 next standalone），避免构建产物 trace 漏文件。

FROM node:24-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# postinstall 会跑 prisma generate，schema 必须先就位
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund --registry=https://registry.npmmirror.com

FROM node:24-bookworm-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    NODE_OPTIONS=--max-old-space-size=3072
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# sitemap 等静态预渲染需要 DATABASE_URL；用 BuildKit secret 注入，不落镜像层、不进 history
RUN --mount=type=secret,id=buildenv \
    set -a && . /run/secrets/buildenv && set +a && \
    npx prisma generate \
 && npm run build \
 && npm run build:worker
RUN npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim AS runner
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates curl tini \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd -g 1001 www \
 && useradd -u 1001 -g 1001 -M -s /usr/sbin/nologin www

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3100 \
    TZ=Asia/Shanghai

COPY --from=builder --chown=www:www /app/node_modules ./node_modules
COPY --from=builder --chown=www:www /app/.next ./.next
COPY --from=builder --chown=www:www /app/public ./public
COPY --from=builder --chown=www:www /app/prisma ./prisma
COPY --from=builder --chown=www:www /app/worker ./worker
COPY --from=builder --chown=www:www /app/scripts ./scripts
COPY --from=builder --chown=www:www /app/package.json ./package.json

# 运行期写入目录由 bind mount 覆盖（uploads 19G / site-assets / tmp）
RUN mkdir -p /app/tmp /app/public/uploads /app/public/site-assets \
 && chown -R www:www /app/tmp /app/public/uploads /app/public/site-assets

USER www
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3100/api/health || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3100"]
