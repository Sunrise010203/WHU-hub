#!/usr/bin/env bash
set -euo pipefail

# Provisioning script for dedicated WHU-hub CI Runner host
# Target profile: Ubuntu 22.04/24.04, 2 vCPU / 2 GB RAM / 40 GB SSD / 3 Mbps

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ACT_RUNNER_IMAGE="${ACT_RUNNER_IMAGE:-docker.io/gitea/act_runner:0.2.11}"

if [[ "${EUID}" -ne 0 ]]; then
  echo "请使用 sudo 或 root 权限执行本脚本。" >&2
  exit 1
fi

echo "[1/7] 检查并配置 2 GB Swap（保障 2 GB 内存机器稳定运行构建）..."
if ! swapon --show | grep -q '/swapfile'; then
  if [[ ! -f /swapfile ]]; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
  if ! grep -q '^/swapfile ' /etc/fstab; then
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
fi

echo "[2/7] 检查并安装 Docker Engine 与 Compose 插件..."
if ! command -v docker >/dev/null 2>&1; then
  apt-get update
  if apt-cache show docker.io >/dev/null 2>&1 && apt-cache show docker-compose-v2 >/dev/null 2>&1; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends docker.io docker-compose-v2 ca-certificates curl
  else
    apt-get install -y --no-install-recommends ca-certificates curl gnupg
    curl -fsSL https://get.docker.com | sh
  fi
elif ! docker compose version >/dev/null 2>&1; then
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends docker-compose-v2 || true
fi
systemctl enable --now docker

echo "[3/7] 配置 Docker 日志轮转与镜像加速..."
mkdir -p /etc/docker
if [[ ! -f /etc/docker/daemon.json ]]; then
  if curl -fsSLI --max-time 5 https://mirror.ccs.tencentyun.com/v2/ >/dev/null 2>&1; then
    cat <<'EOF' > /etc/docker/daemon.json
{
  "registry-mirrors": [
    "https://mirror.ccs.tencentyun.com"
  ],
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  }
}
EOF
  else
    cat <<'EOF' > /etc/docker/daemon.json
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  }
}
EOF
  fi
  systemctl restart docker
fi

echo "[4/7] 创建隔离的 CI 容器网络 whu-ci-net..."
if ! docker network inspect whu-ci-net >/dev/null 2>&1; then
  docker network create whu-ci-net
fi

echo "[5/7] 构建轻量级基础 CI 镜像 whu-hub/ci-base:2026..."
docker build -f "${SCRIPT_DIR}/Dockerfile.ci-base" -t whu-hub/ci-base:2026 "${SCRIPT_DIR}"

echo "[6/7] 预拉取 act_runner 镜像 (${ACT_RUNNER_IMAGE})..."
docker pull "${ACT_RUNNER_IMAGE}"

echo "[7/7] 配置每日 Docker 缓存与已退出容器清理任务..."
cat <<'EOF' > /etc/cron.daily/whu-ci-docker-prune
#!/usr/bin/env bash
set -euo pipefail
docker container prune -f --filter "until=24h" >/dev/null 2>&1 || true
docker image prune -f --filter "until=168h" >/dev/null 2>&1 || true
docker builder prune -f --keep-storage=4g >/dev/null 2>&1 || true
EOF
chmod 0755 /etc/cron.daily/whu-ci-docker-prune

mkdir -p "${SCRIPT_DIR}/data"

cat <<EOF

Runner 宿主机初始化完成！接下来请按以下步骤接入 Gitea：
1. 在 https://git.whu-hub.cn 管理后台 -> Actions -> Runners 获取站点级 Registration Token。
2. 在 ${SCRIPT_DIR} 目录复制配置：
   cp .env.runner.example .env.runner && chmod 600 .env.runner
3. 编辑 .env.runner 填入 GITEA_RUNNER_REGISTRATION_TOKEN。
4. 启动 Runner：
   cd "${SCRIPT_DIR}"
   docker compose -f compose.runner.yaml up -d
   docker compose -f compose.runner.yaml logs -f
EOF
