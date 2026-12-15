#!/usr/bin/env bash
# StoplessLab Studio — 后端更新脚本（由 setup-cms.sh 安装为 /usr/local/sbin/stoplesslab-cms-update）
#
# GitHub Actions 先把 server/ 同步到固定的暂存目录，再以 sudo 运行本脚本：
#   1. 检查暂存目录里的 .mjs 能被 Node 解析
#   2. 备份当前后端，把暂存目录复制进 /opt/stoplesslab-cms/server（归 root，只读）
#   3. 重启 stoplesslab-cms 并检查 /api/health，失败则自动回滚到备份
#
# 不接受任何参数，路径全部写死：部署账号只能更新这一处代码，不能借 sudo 读写别的文件。

set -euo pipefail

STAGING_DIR="/opt/stoplesslab-cms-release/server"
APP_SERVER_DIR="/opt/stoplesslab-cms/server"
BACKUP_DIR="/opt/stoplesslab-cms/server.prev"
SERVICE="stoplesslab-cms"
HEALTH_URL="http://127.0.0.1:3080/api/health"

if [ "$(id -u)" -ne 0 ]; then
  echo "请用 root 或 sudo 运行" >&2
  exit 1
fi

if [ "$#" -ne 0 ]; then
  echo "本脚本不接受参数" >&2
  exit 1
fi

if [ ! -f "${STAGING_DIR}/index.mjs" ]; then
  echo "暂存目录里没有 index.mjs：${STAGING_DIR}" >&2
  exit 1
fi

echo "==> 检查新后端代码能否被 Node 解析"
while IFS= read -r -d '' file; do
  node --check "${file}"
done < <(find "${STAGING_DIR}" -type f -name '*.mjs' -print0)

health_ok() {
  for _ in $(seq 1 15); do
    if curl -fsS --max-time 2 "${HEALTH_URL}" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

install_from() {
  # --no-links：不复制符号链接，避免借暂存目录把别处的文件带进后端目录
  rsync -a --delete --no-links --chown=root:root \
    --chmod=Du=rwx,Dgo=rx,Fu=rw,Fgo=r \
    "$1/" "${APP_SERVER_DIR}/"
}

echo "==> 备份当前后端到 ${BACKUP_DIR}"
mkdir -p "${APP_SERVER_DIR}"
rm -rf "${BACKUP_DIR}"
cp -a "${APP_SERVER_DIR}" "${BACKUP_DIR}"

echo "==> 安装新后端并重启 ${SERVICE}"
install_from "${STAGING_DIR}"
systemctl restart "${SERVICE}"

if health_ok; then
  echo "✅ 后端已更新，健康检查通过"
  exit 0
fi

echo "❌ 新后端启动后健康检查失败，正在回滚" >&2
journalctl -u "${SERVICE}" -n 30 --no-pager >&2 || true
install_from "${BACKUP_DIR}"
systemctl restart "${SERVICE}"
if health_ok; then
  echo "已回滚到上一版后端，服务正常" >&2
else
  echo "回滚后服务仍未通过健康检查，请登录服务器查看 journalctl -u ${SERVICE}" >&2
fi
exit 1
