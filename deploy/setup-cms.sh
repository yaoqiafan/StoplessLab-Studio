#!/usr/bin/env bash
# StoplessLab Studio — 轻量 CMS 后台一键部署脚本（Ubuntu / Debian）
# 零第三方依赖，Node 22+ 原生内置 node:sqlite，常驻内存约 25-35 MB
# 用法：将 server/ 与 deploy/ 上传后在服务器运行：
#   chmod +x deploy/setup-cms.sh
#   sudo ./deploy/setup-cms.sh
# 让 GitHub Actions 一并发布后端时，带上 SSH 部署账号名（非 root 时会为它添加一条仅限更新脚本的 sudo 规则）：
#   sudo DEPLOY_USER=ubuntu ./deploy/setup-cms.sh

set -euo pipefail

APP_DIR="/opt/stoplesslab-cms"
DATA_DIR="/var/lib/stoplesslab-cms"
SERVICE_USER="stoplesslab"
RELEASE_DIR="/opt/stoplesslab-cms-release"
UPDATE_BIN="/usr/local/sbin/stoplesslab-cms-update"
DEPLOY_USER="${DEPLOY_USER:-}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "==> [1/5] 检测 Node.js 版本（推荐 Node 22+ 以启用内置 SQLite）"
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

echo "==> [2/5] 复制零依赖后端代码至 ${APP_DIR}，并交给专用低权限账号 ${SERVICE_USER}"
if ! id -u "${SERVICE_USER}" >/dev/null 2>&1; then
  useradd --system --home-dir "${DATA_DIR}" --no-create-home --shell /usr/sbin/nologin "${SERVICE_USER}"
fi
mkdir -p "${APP_DIR}/server" "${DATA_DIR}/uploads"
# 按 DEPLOY_GUIDE 把 deploy/ 传到 /opt/stoplesslab-cms/deploy 时，源目录和目标是同一处，不用复制
if [ "$(realpath "${PROJECT_ROOT}/server")" != "$(realpath "${APP_DIR}/server")" ]; then
  cp -r "${PROJECT_ROOT}/server/." "${APP_DIR}/server/"
fi
# 代码归 root 只读；数据目录（SQLite、上传图库、签名密钥）归服务账号
chown -R root:root "${APP_DIR}"
chmod -R go-w "${APP_DIR}"
chown -R "${SERVICE_USER}:${SERVICE_USER}" "${DATA_DIR}"
chmod 700 "${DATA_DIR}"

echo "==> [3/5] 安装后端更新脚本 ${UPDATE_BIN}（GitHub Actions 发布后端时调用）"
if ! command -v rsync >/dev/null 2>&1; then
  apt-get install -y rsync
fi
install -o root -g root -m 755 "${SCRIPT_DIR}/stoplesslab-cms-update.sh" "${UPDATE_BIN}"
mkdir -p "${RELEASE_DIR}/server"
if [ -n "${DEPLOY_USER}" ] && [ "${DEPLOY_USER}" != "root" ]; then
  if ! [[ "${DEPLOY_USER}" =~ ^[a-z_][a-z0-9_-]*$ ]]; then
    echo "DEPLOY_USER 只能包含小写字母、数字、下划线和连字符" >&2
    exit 1
  fi
  if ! id -u "${DEPLOY_USER}" >/dev/null 2>&1; then
    echo "找不到部署账号 ${DEPLOY_USER}，请检查 DEPLOY_USER" >&2
    exit 1
  fi
  # 暂存目录交给部署账号写入；它只能通过下面这一条 sudo 规则触发更新，不能直接改线上代码
  chown -R "${DEPLOY_USER}:" "${RELEASE_DIR}"
  SUDOERS_FILE="/etc/sudoers.d/stoplesslab-deploy"
  SUDOERS_TMP="$(mktemp)"
  printf '%s ALL=(root) NOPASSWD: %s\n' "${DEPLOY_USER}" "${UPDATE_BIN}" > "${SUDOERS_TMP}"
  if visudo -cf "${SUDOERS_TMP}" >/dev/null; then
    install -o root -g root -m 440 "${SUDOERS_TMP}" "${SUDOERS_FILE}"
    echo "已允许 ${DEPLOY_USER} 免密运行 ${UPDATE_BIN}（规则在 ${SUDOERS_FILE}）"
  else
    echo "生成的 sudo 规则没通过 visudo 检查，未写入" >&2
    rm -f "${SUDOERS_TMP}"
    exit 1
  fi
  rm -f "${SUDOERS_TMP}"
elif [ ! -f /etc/sudoers.d/stoplesslab-deploy ]; then
  # 以 root 部署：暂存目录只给 root。之前配过 DEPLOY_USER 的话保持原样，重跑脚本不会把它收回
  chown -R root:root "${RELEASE_DIR}"
  chmod 700 "${RELEASE_DIR}"
fi

echo "==> [4/5] 注册 systemd 守护服务 stoplesslab-cms"
cp "${SCRIPT_DIR}/stoplesslab-cms.service" /etc/systemd/system/stoplesslab-cms.service
systemctl daemon-reload
systemctl enable stoplesslab-cms
systemctl restart stoplesslab-cms

echo "==> [5/5] 检查服务健康状态"
sleep 1
curl -fsS http://127.0.0.1:3080/api/health
echo ""
echo "✅ StoplessLab CMS 后台服务已启动！"
echo "   - 数据目录（SQLite + 上传图库）：${DATA_DIR}"
echo "   - 请确认 Nginx / Caddy 已配置 /api/ 与 /uploads/ 反代至 127.0.0.1:3080（参见 deploy/nginx.conf 或 deploy/Caddyfile）"
if [ -f "${DATA_DIR}/.setup-token" ]; then
  echo "   - 首次初始化口令（创建主理人账号时填写，用后自动删除）：$(cat "${DATA_DIR}/.setup-token")"
fi
echo "   - 打开浏览器访问 https://你的域名/#admin 完成首次管理员账号初始化即可开始发帖与管理作品！"
