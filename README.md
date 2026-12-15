# StoplessLab Studio

> 暗黑旗舰 Bento 网格 × 3D 液态铬金 WebGL 沉浸式个人站点，附带一个零依赖的轻量内容后台和一组浏览器内小工具，专为 2 核 2G 级别的轻量云服务器打造。

## 它由哪几部分组成

| 部分 | 位置 | 说明 |
| :--- | :--- | :--- |
| 前端站点 | `src/`、`index.html` | React 19 + Vite 6 + Tailwind 4 + Three.js，打包成纯静态的 `dist/` |
| 阅读器 PWA | `reader.html`、`src/tools/reader/` | 可安装为桌面应用、设为 `.txt` 等文件的默认打开方式，离线可用 |
| 内容后台（可选） | `server/` | Node 22 内置 `node:sqlite`，**零 npm 依赖**，常驻内存约 30 MB。提供文章、作品、时间线、图库、账号与邀请码、访客留言墙，以及笔记本加密同步用的腾讯云 COS 临时凭证 |
| 部署配置 | `deploy/` | Nginx / Caddy 示例、systemd 单元、一键安装脚本、[部署指南](./deploy/DEPLOY_GUIDE.md) |

不启动后台时，前端使用 `src/data/site.ts` 里的默认内容。

### 内置小工具

本地项目笔记本（端到端加密同步到 COS）、万能阅读编辑器、架构草图板、工控报文与字节序计算器、JSON 格式化与代码生成、图片压缩转换、配色与对比度、时间戳与 UUID、番茄钟与待办、ASCII 深海水族箱。工具在浏览器本地运行，处理的文件不会上传。

---

## 本地开发

需要 **Node.js 22.18 或更高**（后台用到内置 SQLite，测试用到内置的 TypeScript 类型剥离）。

```bash
npm ci
npm run dev        # 前端开发服务器，默认 http://localhost:5173
npm run server     # 另开一个终端启动后台，默认 http://127.0.0.1:3080
```

开发服务器会把 `/api` 和 `/uploads` 转发给本机后台。第一次打开 `#admin` 创建主理人账号时需要填写初始化口令，口令在 `data/.setup-token` 里。

| 命令 | 作用 |
| :--- | :--- |
| `npm test` | 运行全部测试（后台认证与接口、阅读器行操作与标签去重、笔记本加密与同步合并、Markdown 转换） |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm run build` | 类型检查 + 生产打包到 `dist/` |
| `npm start` | 后台同时托管 `dist/`，适合本机预览完整站点 |

每个 PR 和每次推送到 `main` 都会由 [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) 跑一遍类型检查、测试和打包。

---

## 后台环境变量

全部可选。生产环境写在 systemd 单元里（`Environment=名称=值`），见 [`deploy/stoplesslab-cms.service`](./deploy/stoplesslab-cms.service)。后台不会读取 `.env` 文件。

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `HOST` | `127.0.0.1` | 监听地址。保持本机地址，由 Nginx / Caddy 对外 |
| `PORT` | `3080` | 监听端口 |
| `DATA_DIR` | `./data` | 数据目录：SQLite 数据库、签名密钥、上传图库都在这里 |
| `UPLOADS_DIR` | `$DATA_DIR/uploads` | 上传图片目录 |
| `DIST_DIR` | `./dist` | `SERVE_STATIC` 开启时托管的前端目录 |
| `SERVE_STATIC` | 关 | 设为 `1` 或 `true`（或启动参数 `--serve-static`）时由后台直接托管前端 |
| `JWT_SECRET` | 自动生成 | 会话签名密钥，至少 24 位。不设置时自动生成并保存到 `$DATA_DIR/.session-secret` |
| `SETUP_TOKEN` | 自动生成 | 首次创建主理人时要填写的口令，至少 16 位。不设置时自动生成到 `$DATA_DIR/.setup-token`，创建后自动删除 |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | 无 | 设置了密码（至少 6 位）且还没有管理员时，启动时直接创建主理人账号，跳过网页初始化。用户名默认 `admin` |
| `TRUST_PROXY` | 只信任本机 | 哪些代理传来的 `X-Forwarded-For` 可信，用于按真实 IP 限流。`off` 完全忽略转发头，`true` 信任所有来源，也可以写逗号分隔的代理 IP |
| `COOKIE_SECURE` | 自动判断 | 强制登录 Cookie 带或不带 `Secure`，取值 `true` / `false` |
| `COS_BUCKET`、`COS_REGION`、`COS_SECRET_ID`、`COS_SECRET_KEY`、`COS_PREFIX` | 无 | 笔记本加密同步用的腾讯云 COS 配置，优先于后台网页里保存的配置；`COS_PREFIX` 默认 `stopless-vault` |

GitHub Actions 自动部署会把后端和前端一起发布，后端启动失败时自动回滚。用到的 Secrets（包括必填的 `SERVER_KNOWN_HOSTS`）和变量见部署指南的「方式二」一节。

---

## 定制内容

- 后台运行时：打开站点的 `#admin`，在网页里编辑档案、作品、文章和时间线，上传的图片会自动转成 WebP。
- 不用后台时：编辑 `src/data/site.ts`。
- 自己的封面图放进 `public/media/`，在作品里填 `coverImage: '/media/xxx.webp'`；短视频建议控制在 1–3 MB，或放在对象存储上，把链接填进 `videoUrl`。`scripts/compress-media.ps1`（需要 FFmpeg）可以把视频转成循环预览片和 WebP 封面。

---

## 部署

完整步骤见 [`deploy/DEPLOY_GUIDE.md`](./deploy/DEPLOY_GUIDE.md)，简要流程：

1. 本机 `npm run build`，把 `dist/` 上传到服务器的 `/var/www/stoplesslab/`。
2. 需要后台时，把 `server/` 和 `deploy/` 上传到 `/opt/stoplesslab-cms/`，运行 `sudo /opt/stoplesslab-cms/deploy/setup-cms.sh`。服务以专用低权限账号 `stoplesslab` 运行。
3. 按 [`deploy/nginx.conf`](./deploy/nginx.conf) 或 [`deploy/Caddyfile`](./deploy/Caddyfile) 配置网站并重载。
4. 打开 `https://你的域名/#admin`，填写 `setup-cms.sh` 打印出的初始化口令，创建主理人账号。

### 轻量服务器省带宽小贴士

1. 国内节点若需用域名访问 80/443 端口，请先完成 ICP 备案；海外/香港节点可直接绑域名，并套一层 CDN 进一步提速。
2. 高清长视频建议存放在对象存储（COS / OSS / R2）或视频平台外链，不要直接占用 3–5 Mbps 的服务器出口带宽。
3. 首屏只加载必需的代码；命令面板、终端、分享卡片、账号与作品弹窗会在页面空闲后再取（浏览器开启省流量模式时不预取）。

---

## 目录速览

```
src/       前端源码（components/ 页面组件，tools/ 小工具，cms/ 后台接口，data/ 默认内容）
server/    零依赖内容后台
deploy/    服务器配置与部署脚本
tests/     node:test 测试（server/ 后台，unit/ 前端纯函数模块）
public/    静态资源、PWA 清单与 Service Worker
docs/      设计方案与验证记录
scripts/   媒体压缩、深海模拟调试脚本
```
