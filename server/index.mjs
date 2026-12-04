import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildClearCookie,
  buildSessionCookie,
  createRateLimiter,
  hashPassword,
  loadOrCreateSecret,
  parseCookies,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './auth.mjs';
import { createStorage } from './storage.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const PORT = Number(process.env.PORT || 3080);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, 'data'));
const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || path.join(DATA_DIR, 'uploads'));
const DIST_DIR = path.resolve(process.env.DIST_DIR || path.join(ROOT_DIR, 'dist'));
const SERVE_STATIC =
  process.env.SERVE_STATIC === '1' ||
  process.env.SERVE_STATIC === 'true' ||
  process.argv.includes('--serve-static');

const MAX_JSON_BYTES = 12 * 1024 * 1024; // 12 MB（支持最大 5MB 图片的 base64 上传）
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB 原始二进制上限

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
const secret = loadOrCreateSecret(DATA_DIR);
const store = await createStorage(DATA_DIR);
const loginLimiter = createRateLimiter({ maxAttempts: 8, windowMs: 15 * 60 * 1000 });

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function isRequestHttps(req) {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  return req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket?.encrypted);
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_JSON_BYTES) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function detectImageType(buf) {
  if (buf.length < 12) return null;
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: 'image/png', ext: '.png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') {
    return { mime: 'image/gif', ext: '.gif' };
  }
  return null;
}

function slugifyId(input, fallbackPrefix = 'item') {
  const clean = String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/[^\x00-\x7f]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (clean.length >= 2) return clean.slice(0, 64);
  return `${fallbackPrefix}-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
}

function getAuthenticatedUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  const payload = verifySessionToken(token, secret);
  if (!payload || typeof payload.sub !== 'number') return null;
  const admin = store.getAdminById(payload.sub);
  if (!admin) return null;
  return { id: admin.id, username: admin.username };
}

function requireAuth(req, res) {
  const user = getAuthenticatedUser(req);
  if (!user) {
    sendJson(res, 401, { error: 'Unauthorized: please sign in first' });
    return null;
  }
  return user;
}

function serveFileSafe(res, baseDir, relPath, cacheControl) {
  const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(baseDir, normalized);
  if (!fullPath.startsWith(baseDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    return false;
  }
  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_MAP[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(url.pathname);
    const method = (req.method || 'GET').toUpperCase();

    // ---- 1. 公开静态上传目录 /uploads/<filename> ----
    if (method === 'GET' && pathname.startsWith('/uploads/')) {
      const filename = path.basename(pathname.slice('/uploads/'.length));
      if (!filename || filename.includes('..')) {
        res.writeHead(400);
        res.end('Bad Request');
        return;
      }
      const served = serveFileSafe(res, UPLOADS_DIR, filename, 'public, max-age=2592000');
      if (!served) {
        res.writeHead(404);
        res.end('Not Found');
      }
      return;
    }

    // ---- 2. 公开健康检查 & 全站内容 API ----
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        engine: store.engine,
        initialized: store.hasAdmin(),
      });
    }

    if (method === 'GET' && pathname === '/api/content') {
      return sendJson(res, 200, {
        profile: store.getProfile(),
        projects: store.listProjects(),
        notes: store.listNotes(false),
        timeline: store.getTimeline(),
      });
    }

    // ---- 3. 认证 API (/api/auth/*) ----
    if (method === 'GET' && pathname === '/api/auth/status') {
      const user = getAuthenticatedUser(req);
      return sendJson(res, 200, {
        initialized: store.hasAdmin(),
        authenticated: Boolean(user),
        user,
        engine: store.engine,
      });
    }

    if (method === 'POST' && pathname === '/api/auth/setup') {
      if (store.hasAdmin()) {
        return sendJson(res, 409, { error: 'Admin account already initialized' });
      }
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      if (username.length < 2 || username.length > 32) {
        return sendJson(res, 400, { error: 'Username must be 2–32 characters' });
      }
      if (password.length < 8) {
        return sendJson(res, 400, { error: 'Password must be at least 8 characters' });
      }
      const user = store.createAdmin(username, hashPassword(password));
      const token = signSessionToken({ sub: user.id, username: user.username }, secret);
      return sendJson(
        res,
        201,
        { ok: true, user },
        { 'Set-Cookie': buildSessionCookie(token, isRequestHttps(req)) },
      );
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const ip = getClientIp(req);
      const rate = loginLimiter.check(ip);
      if (!rate.allowed) {
        return sendJson(res, 429, {
          error: `Too many failed attempts. Try again in ${rate.retryAfterSec}s.`,
        });
      }
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const admin = store.getAdminByUsername(username);
      if (!admin || !verifyPassword(password, admin.password_hash)) {
        loginLimiter.recordFailure(ip);
        return sendJson(res, 401, { error: 'Invalid username or password' });
      }
      loginLimiter.reset(ip);
      const user = { id: admin.id, username: admin.username };
      const token = signSessionToken({ sub: user.id, username: user.username }, secret);
      return sendJson(
        res,
        200,
        { ok: true, user },
        { 'Set-Cookie': buildSessionCookie(token, isRequestHttps(req)) },
      );
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      return sendJson(
        res,
        200,
        { ok: true },
        { 'Set-Cookie': buildClearCookie(isRequestHttps(req)) },
      );
    }

    if (method === 'POST' && pathname === '/api/auth/change-password') {
      const user = requireAuth(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const currentPassword = String(body.currentPassword || '');
      const newUsername = String(body.username || user.username).trim();
      const newPassword = String(body.newPassword || '');

      const admin = store.getAdminById(user.id);
      if (!admin || !verifyPassword(currentPassword, admin.password_hash)) {
        return sendJson(res, 400, { error: 'Current password is incorrect' });
      }
      if (newUsername.length < 2 || newUsername.length > 32) {
        return sendJson(res, 400, { error: 'Username must be 2–32 characters' });
      }
      if (newPassword.length < 8) {
        return sendJson(res, 400, { error: 'New password must be at least 8 characters' });
      }
      store.updateAdminCredentials(user.id, newUsername, hashPassword(newPassword));
      const token = signSessionToken({ sub: user.id, username: newUsername }, secret);
      return sendJson(
        res,
        200,
        { ok: true, user: { id: user.id, username: newUsername } },
        { 'Set-Cookie': buildSessionCookie(token, isRequestHttps(req)) },
      );
    }

    // ---- 4. 管理员 CRUD API (/api/admin/*) ----
    if (pathname.startsWith('/api/admin/')) {
      const user = requireAuth(req, res);
      if (!user) return;

      // 概览：一次性获取全部管理数据（含草稿与图库）
      if (method === 'GET' && pathname === '/api/admin/overview') {
        return sendJson(res, 200, {
          user,
          engine: store.engine,
          profile: store.getProfile(),
          projects: store.listProjects(),
          notes: store.listNotes(true),
          timeline: store.getTimeline(),
          media: store.listMedia(),
        });
      }

      // 全量 JSON 备份导出
      if (method === 'GET' && pathname === '/api/admin/backup') {
        const snapshot = {
          exportedAt: new Date().toISOString(),
          version: '1.0',
          profile: store.getProfile(),
          projects: store.listProjects(),
          notes: store.listNotes(true),
          timeline: store.getTimeline(),
          media: store.listMedia(),
        };
        return sendJson(res, 200, snapshot, {
          'Content-Disposition': `attachment; filename="stoplesslab-backup-${new Date()
            .toISOString()
            .slice(0, 10)}.json"`,
        });
      }

      // 个人简介与站点设置
      if (method === 'PUT' && pathname === '/api/admin/profile') {
        const body = await readJsonBody(req);
        const saved = store.saveProfile(body);
        return sendJson(res, 200, { ok: true, profile: saved });
      }

      // 实验室轨迹时间线
      if (method === 'PUT' && pathname === '/api/admin/timeline') {
        const body = await readJsonBody(req);
        if (!Array.isArray(body.timeline)) {
          return sendJson(res, 400, { error: 'timeline must be an array' });
        }
        const cleaned = body.timeline.map((t) => ({
          period: String(t.period || '').trim(),
          title: String(t.title || '').trim(),
          titleEn: String(t.titleEn || t.title || '').trim(),
          org: String(t.org || '').trim(),
          summary: String(t.summary || '').trim(),
          summaryEn: String(t.summaryEn || t.summary || '').trim(),
        }));
        const saved = store.saveTimeline(cleaned);
        return sendJson(res, 200, { ok: true, timeline: saved });
      }

      // 作品墙 CRUD & 排序
      if (method === 'PUT' && pathname === '/api/admin/projects/reorder') {
        const body = await readJsonBody(req);
        if (!Array.isArray(body.orderedIds)) {
          return sendJson(res, 400, { error: 'orderedIds must be an array' });
        }
        const projects = store.reorderProjects(body.orderedIds.map(String));
        return sendJson(res, 200, { ok: true, projects });
      }

      if (method === 'POST' && pathname === '/api/admin/projects') {
        const body = await readJsonBody(req);
        const title = String(body.title || '').trim();
        if (!title) return sendJson(res, 400, { error: 'Project title is required' });
        const id = body.id ? String(body.id).trim() : slugifyId(title, 'proj');
        const project = {
          ...body,
          id,
          title,
          subtitle: String(body.subtitle || '').trim(),
          subtitleEn: String(body.subtitleEn || body.subtitle || '').trim(),
          category: body.category || 'Visual & 3D',
          year: String(body.year || new Date().getFullYear()),
          role: String(body.role || 'Creator').trim(),
          durationOrMetric: String(body.durationOrMetric || 'Project').trim(),
          description: String(body.description || '').trim(),
          descriptionEn: String(body.descriptionEn || body.description || '').trim(),
          highlights: Array.isArray(body.highlights) ? body.highlights.filter(Boolean) : [],
          highlightsEn: Array.isArray(body.highlightsEn)
            ? body.highlightsEn.filter(Boolean)
            : Array.isArray(body.highlights)
              ? body.highlights.filter(Boolean)
              : [],
          tools: Array.isArray(body.tools) ? body.tools.filter(Boolean) : [],
          visualPreset: body.visualPreset || 'liquid-chrome',
        };
        store.upsertProject(project);
        return sendJson(res, 200, { ok: true, project, projects: store.listProjects() });
      }

      if (method === 'DELETE' && pathname.startsWith('/api/admin/projects/')) {
        const id = pathname.slice('/api/admin/projects/'.length);
        const deleted = store.deleteProject(id);
        return sendJson(res, deleted ? 200 : 404, {
          ok: deleted,
          projects: store.listProjects(),
        });
      }

      // 帖子 / 实验笔记 CRUD
      if (method === 'POST' && pathname === '/api/admin/notes') {
        const body = await readJsonBody(req);
        const title = String(body.title || '').trim();
        if (!title) return sendJson(res, 400, { error: 'Note title is required' });
        const id = body.id ? String(body.id).trim() : slugifyId(title, 'post');
        const contentMd = typeof body.contentMd === 'string' ? body.contentMd : '';
        const wordCount = contentMd.replace(/\s+/g, '').length;
        const estMinutes = Math.max(1, Math.round(wordCount / 360));
        const note = {
          id,
          status: body.status === 'draft' ? 'draft' : 'published',
          date: String(body.date || new Date().toISOString().slice(0, 10)),
          readTime: String(body.readTime || `${estMinutes} 分钟阅读`).trim(),
          readTimeEn: String(body.readTimeEn || `${estMinutes} min read`).trim(),
          category: body.category || 'Architecture',
          tag: String(body.tag || 'Lab Note').trim(),
          title,
          titleEn: String(body.titleEn || title).trim(),
          excerpt: String(body.excerpt || '').trim(),
          excerptEn: String(body.excerptEn || body.excerpt || '').trim(),
          coverImage: body.coverImage ? String(body.coverImage).trim() : undefined,
          repoUrl: body.repoUrl ? String(body.repoUrl).trim() : undefined,
          repoLabel: body.repoLabel ? String(body.repoLabel).trim() : undefined,
          contentMd,
          contentMdEn:
            typeof body.contentMdEn === 'string' && body.contentMdEn.trim()
              ? body.contentMdEn
              : undefined,
          sections: Array.isArray(body.sections) ? body.sections : [],
        };
        const saved = store.upsertNote(note);
        return sendJson(res, 200, { ok: true, note: saved, notes: store.listNotes(true) });
      }

      if (method === 'DELETE' && pathname.startsWith('/api/admin/notes/')) {
        const id = pathname.slice('/api/admin/notes/'.length);
        const deleted = store.deleteNote(id);
        return sendJson(res, deleted ? 200 : 404, {
          ok: deleted,
          notes: store.listNotes(true),
        });
      }

      // 图片上传与图库管理
      if (method === 'GET' && pathname === '/api/admin/uploads') {
        return sendJson(res, 200, { media: store.listMedia() });
      }

      if (method === 'POST' && pathname === '/api/admin/uploads') {
        const body = await readJsonBody(req);
        const dataUrl = String(body.dataUrl || '');
        const commaIdx = dataUrl.indexOf(',');
        const rawBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        if (!rawBase64) {
          return sendJson(res, 400, { error: 'Missing image data' });
        }
        const buf = Buffer.from(rawBase64, 'base64');
        if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
          return sendJson(res, 400, { error: 'Image size must be between 1B and 5MB' });
        }
        const detected = detectImageType(buf);
        if (!detected) {
          return sendJson(res, 400, {
            error: 'Unsupported image format (only WebP, PNG, JPEG, GIF allowed)',
          });
        }
        const id = crypto.randomUUID();
        const filename = `${id}${detected.ext}`;
        fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
        const record = store.addMedia({
          id,
          filename,
          originalName: String(body.originalName || filename).slice(0, 120),
          mimeType: detected.mime,
          sizeBytes: buf.length,
          width: typeof body.width === 'number' ? Math.round(body.width) : null,
          height: typeof body.height === 'number' ? Math.round(body.height) : null,
        });
        return sendJson(res, 201, { ok: true, item: record, media: store.listMedia() });
      }

      if (method === 'DELETE' && pathname.startsWith('/api/admin/uploads/')) {
        const id = pathname.slice('/api/admin/uploads/'.length);
        const filename = store.deleteMedia(id);
        if (!filename) return sendJson(res, 404, { error: 'Media not found' });
        const filePath = path.join(UPLOADS_DIR, path.basename(filename));
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
        return sendJson(res, 200, { ok: true, media: store.listMedia() });
      }

      return sendJson(res, 404, { error: 'Admin endpoint not found' });
    }

    if (pathname.startsWith('/api/')) {
      return sendJson(res, 404, { error: 'API endpoint not found' });
    }

    // ---- 5. 可选静态托管 dist/（本地全栈预览或单服务部署） ----
    if (SERVE_STATIC && method === 'GET') {
      const target = pathname === '/' ? 'index.html' : pathname.slice(1);
      const isHashedAsset = target.startsWith('assets/');
      const served = serveFileSafe(
        res,
        DIST_DIR,
        target,
        isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
      if (served) return;
      // SPA fallback
      const fallbackServed = serveFileSafe(res, DIST_DIR, 'index.html', 'no-cache');
      if (fallbackServed) return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  } catch (err) {
    const status = err?.statusCode || 500;
    console.error('[StoplessCMS Error]', err);
    if (!res.headersSent) {
      sendJson(res, status, { error: err?.message || 'Internal Server Error' });
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(
    `[StoplessCMS] Listening on http://${HOST}:${PORT} | Storage: ${store.engine} (${store.dbPath}) | Static dist: ${SERVE_STATIC ? 'ON' : 'OFF'}`,
  );
});
