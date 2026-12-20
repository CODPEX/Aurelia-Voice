#!/bin/sh
# AURELIA Voice · by CODPEX —— 一条命令部署家庭语音智能中枢。
# 默认拉取 GHCR 多架构镜像；传入 build 可在本机从源码构建。
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT_DIR"

if ! command -v docker >/dev/null 2>&1; then
  echo "未找到 docker。请先在 NAS 上安装 Docker 与 Compose，再重新运行本脚本。" >&2
  exit 1
fi

if docker compose version >/dev/null 2>&1; then
  compose() { docker compose "$@"; }
elif command -v docker-compose >/dev/null 2>&1; then
  compose() { docker-compose "$@"; }
else
  echo "未找到 Docker Compose。请启用 Compose 插件或安装 docker-compose 后重试。" >&2
  exit 1
fi

if [ ! -f .env ]; then
  umask 077
  if command -v openssl >/dev/null 2>&1; then
    ADMIN_PASSWORD=$(openssl rand -hex 12)
  else
    ADMIN_PASSWORD=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' | cut -c1-24)
  fi
  {
    echo "# 由 scripts/deploy.sh 自动生成，请妥善保管。"
    echo "ADMIN_PASSWORD=$ADMIN_PASSWORD"
    echo "PORT=8787"
    echo "TZ=Asia/Shanghai"
  } > .env
  echo "已生成 .env（权限 600）。"
  echo "控制台管理密码：$ADMIN_PASSWORD"
  echo "请立即保存这串密码；之后也可以在 .env 中修改它。"
  echo
fi

MODE=${1:-pull}
case "$MODE" in
  pull)
    echo "正在获取 AURELIA Voice 镜像并启动…"
    if compose pull && compose up -d --no-build; then
      :
    else
      echo "GHCR 暂时不可匿名拉取，尝试从公开的 GitHub Release 获取预构建镜像……" >&2
      case "$(uname -m)" in
        x86_64|amd64) NAS_ARCH=amd64 ;;
        aarch64|arm64) NAS_ARCH=arm64 ;;
        *) NAS_ARCH= ;;
      esac
      VERSION=$(sed -n 's/^[[:space:]]*"version"[[:space:]]*:[[:space:]]*"\([0-9][0-9.]*\)".*/\1/p' package.json 2>/dev/null | head -n 1)
      [ -n "${VERSION:-}" ] || VERSION=2.0.0
      STARTED=0
      if [ -n "$NAS_ARCH" ]; then
        RELEASE_URL="https://github.com/CODPEX/Aurelia-Voice/releases/download/v${VERSION}/aurelia-voice-linux-${NAS_ARCH}.tar.gz"
        ARCHIVE="${TMPDIR:-/tmp}/aurelia-voice-linux-${NAS_ARCH}.tar.gz"
        IMAGE_TAR="${TMPDIR:-/tmp}/aurelia-voice-linux-${NAS_ARCH}.tar"
        DOWNLOADED=0
        if command -v curl >/dev/null 2>&1; then
          curl -fL --retry 3 --connect-timeout 15 "$RELEASE_URL" -o "$ARCHIVE" && DOWNLOADED=1
        elif command -v wget >/dev/null 2>&1; then
          wget -O "$ARCHIVE" "$RELEASE_URL" && DOWNLOADED=1
        fi
        if [ "$DOWNLOADED" -eq 1 ] && gzip -dc "$ARCHIVE" > "$IMAGE_TAR" && docker load -i "$IMAGE_TAR"; then
          if AURELIA_IMAGE="ghcr.io/codpex/aurelia-voice:latest" compose up -d --no-build; then
            STARTED=1
          fi
        fi
        rm -f "$ARCHIVE" "$IMAGE_TAR"
      fi
      if [ "$STARTED" -ne 1 ]; then
        echo "预构建镜像暂时无法取得，自动改为从源码构建（需要能访问 npm）……" >&2
        compose up -d --build
      fi
    fi
    ;;
  build)
    echo "正在从源码构建并启动 AURELIA Voice…"
    compose up -d --build
    ;;
  *)
    echo "用法：scripts/deploy.sh [pull|build]" >&2
    exit 2
    ;;
esac

PORT_VALUE=$(sed -n 's/^[[:space:]]*PORT[[:space:]]*=[[:space:]]*\([0-9][0-9]*\).*/\1/p' .env 2>/dev/null | tail -n 1)
if [ -z "${PORT_VALUE:-}" ]; then
  PORT_VALUE=8787
fi

echo
echo "容器已启动。打开控制台：http://<你的NAS地址>:${PORT_VALUE}"
echo "查看状态：docker ps --filter name=aurelia-voice"
echo "查看日志：docker logs -f aurelia-voice"
echo
compose ps
