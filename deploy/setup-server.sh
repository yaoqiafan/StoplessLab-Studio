#!/usr/bin/env bash
# StoplessLab Studio — 轻量云服务器一键初始化脚本（Ubuntu / Debian 通用）
# 用法：
#   chmod +x setup-server.sh
#   sudo ./setup-server.sh your-domain.com caddy   # 推荐：自动申请免费 HTTPS
#   sudo ./setup-server.sh your-domain.com nginx   # 或使用 Nginx（适合已有 Nginx 环境）

set -euo pipefail

DOMAIN="${1:-_}"
ENGINE="${2:-caddy}"
SITE_DIR="/var/www/stoplesslab"

echo "==> [1/4] 创建静态站点目录: ${SITE_DIR}"
mkdir -p "${SITE_DIR}"
chmod -R 755 "${SITE_DIR}"

if [ "${ENGINE}" = "caddy" ]; then
  echo "==> [2/4] 安装 Caddy（自动免费 HTTPS + Zstd/Gzip 压缩）"
  if ! command -v caddy >/dev/null 2>&1; then
    apt-get update -y
    apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -y
    apt-get install -y caddy
  fi

  echo "==> [3/4] 写入 /etc/caddy/Caddyfile (域名: ${DOMAIN})"
  if [ "${DOMAIN}" = "_" ]; then
    LISTEN_ADDR=":80"
  else
    LISTEN_ADDR="${DOMAIN}"
  fi

  cat > /etc/caddy/Caddyfile <<EOF
${LISTEN_ADDR} {
    root * ${SITE_DIR}
    encode zstd gzip

    @assets path /assets/*
    header @assets Cache-Control "public, max-age=31536000, immutable"

    file_server
    try_files {path} /index.html
}
EOF

  echo "==> [4/4] 重载 Caddy 服务"
  systemctl enable caddy
  systemctl restart caddy
  echo "✅ Caddy 初始化完成！现在把 dist/ 文件上传到 ${SITE_DIR} 即可访问。"
else
  echo "==> [2/4] 安装 Nginx"
  if ! command -v nginx >/dev/null 2>&1; then
    apt-get update -y
    apt-get install -y nginx
  fi

  echo "==> [3/4] 写入 /etc/nginx/conf.d/stoplesslab.conf (域名: ${DOMAIN})"
  cat > /etc/nginx/conf.d/stoplesslab.conf <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

    root ${SITE_DIR};
    index index.html;

    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_comp_level 6;
    gzip_types text/plain text/css text/javascript application/javascript application/json image/svg+xml;

    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, max-age=31536000, immutable";
        access_log off;
    }

    location ~* \.(webp|avif|png|jpg|jpeg|svg|ico|woff2|mp4|webm)$ {
        expires 30d;
        add_header Cache-Control "public, max-age=2592000";
        access_log off;
    }

    location / {
        try_files \$uri \$uri/ /index.html;
        add_header Cache-Control "no-cache";
    }
}
EOF

  echo "==> [4/4] 校验并重载 Nginx"
  nginx -t
  systemctl enable nginx
  systemctl restart nginx
  echo "✅ Nginx 初始化完成！现在把 dist/ 文件上传到 ${SITE_DIR} 即可访问。"
fi
