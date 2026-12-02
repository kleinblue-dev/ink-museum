# syntax=docker/dockerfile:1
# 墨馆 v2 · 生产镜像（同端口托管前台静态文件 + 零依赖 Node API）
#
# 构建上下文 = 仓库根目录（ink-museum/）：
#   docker build -f deploy/Dockerfile -t ink-museum:2.0.0 .
# 或直接：docker compose -f deploy/docker-compose.yml build
#
# 设计要点：
# - node:24-slim：Node 24 内置 node:sqlite（后端 v2 用），无需 npm install（零依赖）。
# - 非 root 运行（镜像自带 node 用户，uid 1000）。
# - DATA_DIR=/data 为数据卷（museum.db / images/），PUBLIC_DIR=/app 为前台静态文件根。
# - HEALTHCHECK 用 Node 内置 fetch 轮询 /api/health，不依赖 curl/wget。
FROM node:24.14-slim

LABEL org.opencontainers.image.title="ink-museum" \
      org.opencontainers.image.description="墨馆 · 水墨小馆（静态前台 + 零依赖 Node API）" \
      org.opencontainers.image.version="2.1.1" \
      org.opencontainers.image.licenses="SEE LICENSE IN CREDITS.md"

ENV NODE_ENV=production \
    PORT=8790 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    PUBLIC_DIR=/app \
    TRUST_PROXY=0 \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning

WORKDIR /app

# 只复制运行期需要的文件；node_modules / _qa-artifacts / scripts 等由
# deploy/Dockerfile.dockerignore 排除（Dockerfile 专用 ignore 文件）。
COPY --chown=node:node package.json ./
COPY --chown=node:node index.html admin.html manifest.webmanifest robots.txt ./
COPY --chown=node:node css ./css
COPY --chown=node:node js ./js
COPY --chown=node:node content ./content
COPY --chown=node:node assets ./assets
COPY --chown=node:node data ./data
COPY --chown=node:node server ./server

# 数据目录：命名卷挂载后以卷为准；无卷时也可写（本地调试）
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]

# 降权运行（node 用户已存在于官方镜像）
USER node

EXPOSE 8790

# 容器健康检查：/api/health 200 即健康（含 db/agent 字段由后端 v2 提供）
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8790)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# 优雅退出：后端处理 SIGTERM 并 checkpoint WAL
STOPSIGNAL SIGTERM

CMD ["node", "server/index.mjs"]