# StoplessLab Studio

> 暗黑旗舰 Bento 网格 × 3D 液态铬金 WebGL 沉浸式个人创意站点，专为轻量云服务器打造的纯静态高性能架构。

## 核心亮点

- **3D 液态铬金互动首屏**：基于 Three.js 程序化生成暗黑摄影棚柔光箱环境与虹彩液态铬金雕塑，支持鼠标拖拽惯性旋转与视差跟随；**0 外部 `.glb` / HDRI 模型下载**，3Mbps 轻量服务器也能秒开。
- **暗黑旗舰 Bento 网格**：鼠标追踪聚光灯高光边框、实时城市数字时钟、3×3 核心能力栈交互卡、零外链带宽的 **Web Audio API 实时合成暗黑氛围音景**。
- **作品墙与沉浸式弹窗**：支持分类丝滑筛选、自定义动效光标（`DRAG 3D` / `VIEW` / `PLAY`）、弹窗直接支持高清视频与图文展示。
- **全局命令面板**：按 `Ctrl + K`（macOS 为 `⌘ + K`）快速跳转板块、搜索作品、开关 3D 自转或背景音景。
- **极致轻量化**：纯静态打包输出 `dist/`，无需在轻量服务器上常驻 Node.js 进程，Nginx/Caddy 托管内存占用 `< 50MB`。

---

## 本地运行

```bash
npm install
npm run dev
```

打开浏览器访问终端输出的地址（默认 `http://localhost:5173`）。

---

## 2 分钟定制个人内容

整站所有文案、作品集、视频链接、邮箱和社交媒体都集中在同一个文件中：

- 编辑 `src/data/site.ts`
- 如果要放自己的封面图或短视频：
  1. 将压缩后的 `.webp` 图片放进 `public/media/`，在对应作品配置 `coverImage: '/media/xxx.webp'`
  2. 短视频建议控制在 `1–3MB`（或上传至腾讯云 COS / 阿里云 OSS / Cloudflare R2），将链接填入 `videoUrl`

---

## 轻量云服务器部署（Nginx / Caddy）

### 1. 本地打包纯静态文件

```bash
npm run build
```

打包产物位于 `dist/` 目录。

### 2. 上传到轻量服务器

```bash
scp -r dist/* root@你的服务器IP:/var/www/stoplesslab/
```

### 3. 配置 Web 服务（二选一）

- **Nginx**：参考 [`deploy/nginx.conf`](./deploy/nginx.conf)，开启 Gzip 与静态强缓存，重载配置 `nginx -s reload`。
- **Caddy（推荐，自动免费 HTTPS）**：参考 [`deploy/Caddyfile`](./deploy/Caddyfile)，填上你的域名即可自动签发证书。

### 轻量服务器省带宽小贴士
1. 国内节点若需用域名访问 80/443 端口，请先完成 ICP 备案；海外/香港节点可直接绑域名，并免费套一层 Cloudflare CDN 进一步提速。
2. 高清长视频建议存放在对象存储（COS / OSS / R2）或 B 站外链，不要直接占用轻量服务器的 3M–5M 出口带宽。
