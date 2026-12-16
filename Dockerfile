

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
# 用法1（默认，用 .env 里的值）：
#   docker build --secret id=buildenv,src=.env -t iceb-ai:xxx .
# 用法2（临时覆盖 DATABASE_URL，构建机连不同库时；值来自环境变量，不落盘不进 history）：
#   PowerShell: $env:DATABASE_URL="postgresql://user:pass@host:5432/db"
#   docker build --secret id=buildenv,src=.env --secret id=dburl,env=DATABASE_URL -t iceb-ai:xxx .
RUN --mount=type=secret,id=buildenv,required=true \
    --mount=type=secret,id=dburl \
    set -a && . /run/secrets/buildenv && set +a && \
    if [ -f /run/secrets/dburl ]; then export DATABASE_URL="$(cat /run/secrets/dburl)"; fi && \
    npx prisma generate \
 && npm run build \
 && npm run build:worker
# prunes dev 依赖，但 prisma CLI（devDep）是 /install 安装向导初始化表结构用的，单独装回（--no-save 不动 package.json）
RUN npm prune --omit=dev --no-audit --no-fund \
 && npm i --no-audit --no-fund --registry=https://registry.npmmirror.com prisma@6.16.0 --no-save

FROM node:24-bookworm-slim AS runner
WORKDIR /app
# apt upgrade 消 Debian 系统包 CVE（krb5/glibc/openssl/pam 等）；
# npm 升到最新消基础镜像自带 npm 的 tar/minimatch CVE（安装向导直调 .bin/prisma，不依赖 npx）
# tar@7.5.24 / minimatch@10.2.6 是 npm 依赖范围内的修复版（^7.5.22 / ^10.2.5）。
# 不能用 --prefix 直装 npm 目录（会按其 package.json 重装整树、@npmcli/docs 404），改为临时目录装好后覆盖其内置副本
RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends openssl ca-certificates curl tini \
 && npm i -g npm@12.2.3 --registry=https://registry.npmmirror.com \
 && mkdir -p /tmp/npmpatch \
 && cd /tmp/npmpatch \
 && npm init -y >/dev/null \
 && npm i --no-audit --no-fund --registry=https://registry.npmmirror.com tar@7.5.24 minimatch@10.2.6 \
 && rm -rf /usr/local/lib/node_modules/npm/node_modules/tar /usr/local/lib/node_modules/npm/node_modules/minimatch \
 && cp -r node_modules/. /usr/local/lib/node_modules/npm/node_modules/ \
 && cd / \
 && rm -rf /tmp/npmpatch \
 && npm -v \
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
# 容器内必须监听 0.0.0.0：端口映射（docker-proxy→容器网卡）访问的不是容器回环；
# 对外暴露由 compose 的 127.0.0.1:3101:3100 绑定控制，安全边界在宿主侧
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3100"]
