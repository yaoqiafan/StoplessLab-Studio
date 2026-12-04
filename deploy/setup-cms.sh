#!/usr/bin/env bash
# StoplessLab Studio — 轻量 CMS 后台一键部署脚本（Ubuntu / Debian）
# 零第三方依赖，Node 22+ 原生内置 node:sqlite，常驻内存约 25-35 MB
# 用法：将 server/ 与 deploy/ 上传后在服务器运行：
#   chmod +x deploy/setup-cms.sh
#   sudo ./deploy/setup-cms.sh

set -euo pipefail

APP_DIR="/opt/stoplesslab-cms"
DATA_DIR="/var/lib/stoplesslab-cms"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "==> [1/4] 检测 Node.js 版本（推荐 Node 22+ 以启用内置 SQLite）"
NEED_NODE=0
if ! command -v node >/dev/null 2>&1; then
  NEED_NODE=1
else
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "${NODE_MAJOR}" -lt 22 ]; then
    echo "当前 Node 版本为 v$(node -v)，将升级至 Node 22 LTS..."
    NEED_NODE=1
  fi
fi

if [ "${NEED_NODE}" -eq 1 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
echo "Node.js 就绪: $(node -v)"

echo "==> [2/4] 复制零依赖后端代码至 ${APP_DIR}"
mkdir -p "${APP_DIR}/server" "${DATA_DIR}/uploads"
cp -r "${PROJECT_ROOT}/server/." "${APP_DIR}/server/"
chmod 700 "${DATA_DIR}"

echo "==> [3/4] 注册 systemd 守护服务 stoplesslab-cms"
cp "${SCRIPT_DIR}/stoplesslab-cms.service" /etc/systemd/system/stoplesslab-cms.service
systemctl daemon-reload
systemctl enable stoplesslab-cms
systemctl restart stoplesslab-cms

echo "==> [4/4] 检查服务健康状态"
sleep 1
curl -fsS http://127.0.0.1:3080/api/health
echo ""
echo "✅ StoplessLab CMS 后台服务已启动！"
echo "   - 数据目录（SQLite + 上传图库）：${DATA_DIR}"
echo "   - 请确认 Nginx / Caddy 已配置 /api/ 与 /uploads/ 反代至 127.0.0.1:3080（参见 deploy/nginx.conf 或 deploy/Caddyfile）"
echo "   - 打开浏览器访问 https://你的域名/#admin 完成首次管理员账号初始化即可开始发帖与管理作品！"
