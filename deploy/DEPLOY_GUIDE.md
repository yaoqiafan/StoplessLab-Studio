# 轻量云服务器部署保姆级指南（StoplessLab Studio）

> 适用配置：腾讯云 / 阿里云 / 华为云 / 海外 VPS 任意 **1核2G 或 2核2G 轻量应用服务器**（纯静态托管，常驻内存 `< 50MB`）。

---

## 方式一：最快 3 分钟手动上线

### 1. 服务器开放端口
在云厂商控制台的 **防火墙 / 安全组** 中放行：
- `80`（HTTP）
- `443`（HTTPS）

### 2. 登录服务器执行一键初始化脚本
上传 `deploy/setup-server.sh` 到服务器（或直接复制脚本内容执行）：

```bash
chmod +x setup-server.sh

# 情况 A：已有域名并解析到服务器 IP（推荐 Caddy，自动申请免费 HTTPS 证书）
sudo ./setup-server.sh your-domain.com caddy

# 情况 B：暂时只用公网 IP 预览（不申请证书，直接走 80 端口）
sudo ./setup-server.sh _ nginx
```

### 3. 在本地电脑打包并上传 `dist/`
在项目根目录 `f:\视频制作\StoplessLab-Studio` 打开终端：

```powershell
npm run build
scp -r dist/* root@你的服务器公网IP:/var/www/stoplesslab/
```

浏览器打开 `https://your-domain.com`（或 `http://你的服务器公网IP`）即可上线！

---

## 方式二：GitHub Actions 推送代码自动发版（推荐长期使用）

项目已内置 `.github/workflows/deploy.yml`。配置完成后，以后每次 `git push` 到 `main` 分支都会自动测试、打包，把后端 `server/` 和前端 `dist/` 一起发布到你的轻量服务器。

先按下文「方式三」在服务器上跑过一次 `setup-cms.sh`，自动发版才能更新后端。

### 1. 在 GitHub 仓库 → `Settings` → `Secrets and variables` → `Actions` 添加 **Secrets**：
| Secret 名称 | 填写内容 |
| :--- | :--- |
| `SERVER_HOST` | 轻量服务器公网 IP（如 `43.138.xx.xx`） |
| `SERVER_USER` | SSH 用户名（通常为 `root` 或 `ubuntu`） |
| `SERVER_SSH_KEY` | 用于登录服务器的 SSH 私钥全文（`-----BEGIN OPENSSH PRIVATE KEY----- ...`） |
| `SERVER_PORT` | （可选）SSH 端口，默认 `22` |
| `SERVER_DEPLOY_PATH` | （可选）网站目录，默认 `/var/www/stoplesslab` |
| `SERVER_KNOWN_HOSTS` | **必填**。服务器主机公钥，见下面第 2 步。部署只连公钥对得上的服务器，防止被冒充 |

### 2. 获取并核对 `SERVER_KNOWN_HOSTS`

在自己电脑上运行（端口不是 22 时改成实际端口）：

```bash
ssh-keyscan -p 22 服务器IP
```

把输出的几行整段粘进 Secret。粘之前最好核对一下指纹：在服务器上运行 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`，再在自己电脑上运行 `ssh-keyscan -p 22 服务器IP | ssh-keygen -lf -`，两边的 ED25519 指纹应当一致。重装系统或更换服务器后要重新获取。

### 3. 让部署账号能更新后端

部署会把 `server/` 传到服务器的 `/opt/stoplesslab-cms-release/server/`，再运行 `setup-cms.sh` 装好的 `/usr/local/sbin/stoplesslab-cms-update`。这个脚本先检查代码能否解析，备份旧版，换上新版并重启服务；健康检查失败会自动回滚，前端也不会被替换。

- `SERVER_USER` 是 `root`：直接运行一次 `sudo ./deploy/setup-cms.sh` 即可。
- `SERVER_USER` 是普通账号（如 `ubuntu`）：运行 `sudo DEPLOY_USER=ubuntu ./deploy/setup-cms.sh`。脚本会把暂存目录交给这个账号，并在 `/etc/sudoers.d/stoplesslab-deploy` 写入一条规则，只允许它免密运行这一个更新脚本。更新脚本不接受参数，路径全部写死。

只想发布前端时，在 **Variables** 里新增 `DEPLOY_BACKEND`，值为 `false`。

### 4. 在同页面的 **Variables** 标签页新增变量：
- 名称：`ENABLE_AUTO_DEPLOY`
- 值：`true`

不设这个变量时，推送代码不会部署，但可以在 GitHub 的 Actions 页手动运行 Deploy 工作流。

之后只要在本地修改作品或文案后 `git push`，约 1 分钟内线上站点就会自动更新！

部署前会先跑一遍测试，测试不通过就不会上传。另有 `.github/workflows/ci.yml` 在每个 PR 和每次推送时做类型检查、测试和打包，它不需要任何密钥。

> 改了 `deploy/` 里的 Nginx、Caddy 或 systemd 配置时，自动部署不会替你更新它们，仍需登录服务器手动替换并重载。

---

## 3Mbps–5Mbps 小带宽提速秘籍

1. **首屏 3D 零模型负担**：本项目的 3D 光学模型全部由 Three.js / GLSL 实时渲染，无需下载几十 MB 的 `.glb`。
2. **图片与短视频先压缩再放进 `public/media/`**：
   - 使用项目自带的 `scripts/compress-media.ps1` 一键把原片压成 `< 1.5MB` 的静音循环预览片和 `.webp` 封面图。
3. **高清完整大片外链分流**：
   - 超过 `5MB` 的 4K 完整作品视频，建议存放在 **腾讯云 COS / 阿里云 OSS / Cloudflare R2** 或嵌入 **B 站视频链接**，把外链填进 `src/data/site.ts` 的 `videoUrl` 字段即可，完全不堵轻量云小水管。
4. **国内 vs 海外节点提示**：
   - **国内轻量云**：绑定域名走 80/443 需先完成 ICP 备案；备案前可先用 IP 或海外节点测试。
   - **海外 / 香港轻量云**：免备案直接绑域名，可在前面免费套一层 **Cloudflare CDN**，全国访问更稳且隐藏源站 IP。

---

## 方式三：启用在线管理后台（Node.js + SQLite 轻量 CMS）

后台服务位于 `server/`，**零第三方 npm 依赖**，使用 Node 22+ 原生 `node:sqlite` 单文件数据库，常驻内存仅约 **30 MB**。

### 1. 上传静态前端 + `server/` + `deploy/` 到轻量云
```powershell
npm run build
scp -r dist/* root@你的服务器IP:/var/www/stoplesslab/
ssh root@你的服务器IP "mkdir -p /opt/stoplesslab-cms/server /opt/stoplesslab-cms/deploy"
scp -r server/* root@你的服务器IP:/opt/stoplesslab-cms/server/
scp -r deploy/* root@你的服务器IP:/opt/stoplesslab-cms/deploy/
```

### 2. 在服务器启动守护服务（首次执行一次即可）
```bash
chmod +x /opt/stoplesslab-cms/deploy/setup-cms.sh
sudo /opt/stoplesslab-cms/deploy/setup-cms.sh
```

### 3. 在 Nginx 或 Caddy 中启用 `/api/` 与 `/uploads/` 反代
参考最新 [deploy/nginx.conf](./nginx.conf) 或 [deploy/Caddyfile](./Caddyfile) 重载配置：
- **Nginx**：`sudo nginx -t && sudo systemctl reload nginx`
- **Caddy**：`sudo systemctl reload caddy`

### 4. 打开浏览器初始化主理人账号
访问 `https://你的域名/#admin`（或点击页脚低调的「管理」按钮 / 按 `Ctrl+K` 搜索 `admin`），首次打开会引导你创建管理员用户名与强密码；创建完成后即可在线发 Markdown 帖子、自动 WebP 传图、发布排序作品与编辑个人档案！

为防止站点刚上线时被别人抢先注册主理人，初始化页面需要填写一次**初始化口令**。`setup-cms.sh` 运行结束时会打印它，也可以随时在服务器上查看：

```bash
sudo cat /var/lib/stoplesslab-cms/.setup-token
```

创建管理员后口令文件会自动删除。也可以在 systemd 单元里用 `Environment=SETUP_TOKEN=至少16位的自定义口令` 指定。

### 5. 安全相关说明
- 服务以专用账号 `stoplesslab` 运行，只能写 `/var/lib/stoplesslab-cms/`。从旧版本升级时请重新运行一次 `setup-cms.sh`（会创建账号并把数据目录交给它），否则服务会因读不到旧的 root 文件而启动失败。
- 登录、注册、留言的限流按真实客户端 IP 计算：后端只在请求来自本机代理时读取 `X-Forwarded-For`，并只取最右一项。若 Node 前面的代理不在本机，用 `TRUST_PROXY=代理IP` 指定；`TRUST_PROXY=off` 则完全忽略转发头。
- 修改密码后，所有设备上的旧登录会话立即失效。
- 服务端 500 错误只返回通用提示，具体原因写在 `journalctl -u stoplesslab-cms` 里。

> 整站数据集中在 `/var/lib/stoplesslab-cms/`（包含 `stoplesslab.db` 与 `uploads/`），也可以直接在后台「档案与设置」中一键下载全站 JSON 备份。
