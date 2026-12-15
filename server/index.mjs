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
  loadOrCreateSetupToken,
  parseCookies,
  parseTrustProxy,
  passwordFingerprint,
  publicErrorMessage,
  resolveClientIp,
  resolveRequestHttps,
  SESSION_COOKIE_NAME,
  setupTokenMatches,
  signSessionToken,
  tokenMatchesPassword,
  verifyPassword,
  verifySessionToken,
} from './auth.mjs';
import {
  decryptServerSecret,
  encryptServerSecret,
  issueTencentCosSts,
  maskSecret,
} from './cos-sts.mjs';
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
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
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
const registerLimiter = createRateLimiter({ maxAttempts: 10, windowMs: 15 * 60 * 1000 });
const reactionLimiter = createRateLimiter({ maxAttempts: 60, windowMs: 60 * 1000 });
const signalLimiter = createRateLimiter({ maxAttempts: 6, windowMs: 10 * 60 * 1000 });
const setupLimiter = createRateLimiter({ maxAttempts: 10, windowMs: 15 * 60 * 1000 });
const TRUST_PROXY = parseTrustProxy(process.env.TRUST_PROXY);

// 还没有管理员时准备首次初始化口令（已有管理员则清理残留口令文件）
let setupToken = null;
if (store.hasAdmin()) {
  const stale = path.join(DATA_DIR, '.setup-token');
  if (fs.existsSync(stale)) fs.rmSync(stale, { force: true });
} else {
  setupToken = loadOrCreateSetupToken(DATA_DIR);
  console.log(
    setupToken.source === 'env'
      ? '[StoplessCMS] No admin yet. First-time setup requires the SETUP_TOKEN environment value.'
      : `[StoplessCMS] No admin yet. First-time setup token is in ${setupToken.file} (readable by the service user only).`,
  );
}
const SIGNAL_COLORS = new Set(['#38BDF8', '#818CF8', '#34D399', '#FBBF24', '#C084FC', '#FB7185']);

function getClientIp(req) {
  return resolveClientIp(req, TRUST_PROXY);
}

function isRequestHttps(req) {
  return resolveRequestHttps(req, TRUST_PROXY, process.env.COOKIE_SECURE);
}

/** 签发会话令牌，带上密码指纹，改密码后旧令牌自动失效 */
function issueSessionToken(userId) {
  const account = store.getUserById(userId);
  if (!account) throw new Error('Account vanished while issuing session');
  return signSessionToken(
    {
      sub: Number(account.id),
      username: account.username,
      role: account.role === 'admin' ? 'admin' : 'member',
      pwv: passwordFingerprint(account.password_hash, secret),
    },
    secret,
  );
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
  const user = store.getUserById(payload.sub);
  if (!user || user.status !== 'active') return null;
  if (!tokenMatchesPassword(payload, user.password_hash, secret)) return null;
  return {
    id: Number(user.id),
    username: user.username,
    displayName: user.display_name || user.username,
    role: user.role === 'admin' ? 'admin' : 'member',
  };
}

function requireAuth(req, res) {
  const user = getAuthenticatedUser(req);
  if (!user) {
    sendJson(res, 401, { error: '请先登录账号 / Unauthorized: please sign in first' });
    return null;
  }
  return user;
}

function requireAdmin(req, res) {
  const user = requireAuth(req, res);
  if (!user) return null;
  if (user.role !== 'admin') {
    sendJson(res, 403, { error: '仅限主理人访问后台管理 / Forbidden: admin privileges required' });
    return null;
  }
  return user;
}

function isValidUsername(username) {
  return /^[a-zA-Z0-9._-]{2,32}$/.test(username);
}

/** 读取腾讯云 COS STS 配置（环境变量优先，其次读取 SQLite 中加密保存的后台配置） */
function resolveCosStsConfig() {
  const saved = store.getKv('cos_sts_config') || {};
  const bucket = (process.env.COS_BUCKET || saved.bucket || '').trim();
  const region = (process.env.COS_REGION || saved.region || '').trim();
  const basePrefix = (process.env.COS_PREFIX || saved.basePrefix || 'stopless-vault')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  const secretId = (process.env.COS_SECRET_ID || saved.secretId || '').trim();
  const secretKey = (
    process.env.COS_SECRET_KEY ||
    decryptServerSecret(saved.secretKeyEnc || '', secret)
  ).trim();
  const fromEnv = Boolean(
    process.env.COS_BUCKET &&
      process.env.COS_REGION &&
      process.env.COS_SECRET_ID &&
      process.env.COS_SECRET_KEY,
  );
  const configured = Boolean(bucket && region && secretId && secretKey);
  return { configured, fromEnv, bucket, region, basePrefix, secretId, secretKey };
}

function serveFileSafe(res, baseDir, relPath, cacheControl) {
  const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(baseDir, normalized);
  if (fullPath !== baseDir && !fullPath.startsWith(baseDir + path.sep)) {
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
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      throw Object.assign(new Error('Malformed URL'), { statusCode: 400 });
    }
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

    // 公开轻量访客能量脉冲计数 API
    if (method === 'GET' && pathname === '/api/reactions') {
      return sendJson(res, 200, { reactions: store.listReactions() });
    }

    if (method === 'POST' && pathname.startsWith('/api/reactions/') && pathname.endsWith('/pulse')) {
      const rawKey = pathname.slice('/api/reactions/'.length, -'/pulse'.length);
      const key = rawKey.trim();
      if (!/^[a-z0-9:_-]{2,80}$/i.test(key)) {
        return sendJson(res, 400, { error: 'Invalid reaction target key' });
      }
      const ip = getClientIp(req);
      const rate = reactionLimiter.check(ip);
      if (!rate.allowed) {
        return sendJson(res, 429, { error: 'Pulse rate limit reached, please wait a moment' });
      }
      reactionLimiter.recordFailure(ip);
      const count = store.incrementReaction(key, 1);
      return sendJson(res, 200, { ok: true, key, count });
    }

    // 深空访客电台信号墙 API（公开读取 + 限流发送）
    if (method === 'GET' && pathname === '/api/signals') {
      return sendJson(res, 200, { signals: store.listSignals(24) });
    }

    if (method === 'POST' && pathname === '/api/signals') {
      const ip = getClientIp(req);
      const rate = signalLimiter.check(ip);
      if (!rate.allowed) {
        return sendJson(res, 429, {
          error: `发射过于频繁，请 ${rate.retryAfterSec} 秒后再试 / Too many signals`,
        });
      }
      const body = await readJsonBody(req);
      const cleanStr = (v, max) =>
        String(v || '')
          .replace(/[\r\n\t]+/g, ' ')
          .replace(/[<>]/g, '')
          .trim()
          .slice(0, max);
      const message = cleanStr(body.message, 80);
      if (message.length < 2) {
        return sendJson(res, 400, { error: '信号内容需在 2–80 字之间 / Signal must be 2–80 chars' });
      }
      const nickname = cleanStr(body.nickname, 20) || '星际访客';
      const city = cleanStr(body.city, 16);
      const rawColor = String(body.color || '#38BDF8').toUpperCase();
      const color = SIGNAL_COLORS.has(rawColor) ? rawColor : '#38BDF8';
      signalLimiter.recordFailure(ip);
      const signal = store.addSignal({ nickname, city, color, message });
      return sendJson(res, 201, { ok: true, signal, signals: store.listSignals(24) });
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
        return sendJson(res, 409, { error: '主理人账号已初始化 / Admin account already initialized' });
      }
      const setupIp = getClientIp(req);
      const setupRate = setupLimiter.check(setupIp);
      if (!setupRate.allowed) {
        return sendJson(res, 429, {
          error: `尝试过于频繁，请 ${setupRate.retryAfterSec} 秒后再试 / Too many attempts`,
        });
      }
      const body = await readJsonBody(req);
      if (!setupToken || !setupTokenMatches(String(body.setupToken || ''), setupToken.token)) {
        setupLimiter.recordFailure(setupIp);
        return sendJson(res, 403, {
          error:
            '初始化口令不正确：请在服务器上查看数据目录里的 .setup-token 文件 / Invalid setup token: read .setup-token in the server data directory',
        });
      }
      const username = String(body.username || '').trim();
      const displayName = String(body.displayName || username).trim().slice(0, 40);
      const password = String(body.password || '');
      if (!isValidUsername(username)) {
        return sendJson(res, 400, {
          error: '用户名需为 2–32 位字母/数字/下划线/点 / Username must be 2–32 valid characters',
        });
      }
      if (password.length < 8) {
        return sendJson(res, 400, { error: '密码至少需要 8 位 / Password must be at least 8 characters' });
      }
      const user = store.createUser({
        username,
        displayName,
        passwordHash: hashPassword(password),
        role: 'admin',
      });
      if (setupToken?.file) fs.rmSync(setupToken.file, { force: true });
      setupToken = null;
      setupLimiter.reset(setupIp);
      const token = issueSessionToken(user.id);
      return sendJson(
        res,
        201,
        { ok: true, user },
        { 'Set-Cookie': buildSessionCookie(token, isRequestHttps(req)) },
      );
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      if (!store.hasAdmin()) {
        return sendJson(res, 400, {
          error: '站点尚未初始化主理人账号 / Site admin has not been initialized yet',
        });
      }
      const ip = getClientIp(req);
      const rate = registerLimiter.check(ip);
      if (!rate.allowed) {
        return sendJson(res, 429, {
          error: `尝试过于频繁，请 ${rate.retryAfterSec} 秒后再试 / Too many attempts`,
        });
      }
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const displayName = String(body.displayName || username).trim().slice(0, 40);
      const password = String(body.password || '');
      const inviteCode = String(body.inviteCode || '').trim();

      if (!inviteCode) {
        registerLimiter.recordFailure(ip);
        return sendJson(res, 400, { error: '当前仅支持邀请码注册，请填写邀请码 / Invite code is required' });
      }
      if (!isValidUsername(username)) {
        return sendJson(res, 400, {
          error: '用户名需为 2–32 位字母、数字、下划线或短横线 / Invalid username format',
        });
      }
      if (password.length < 8) {
        return sendJson(res, 400, { error: '密码至少需要 8 位 / Password must be at least 8 characters' });
      }

      const result = store.registerWithInvite({
        username,
        displayName,
        passwordHash: hashPassword(password),
        inviteCode,
      });
      if (!result.ok) {
        registerLimiter.recordFailure(ip);
        return sendJson(res, result.status || 400, { error: result.error });
      }
      registerLimiter.reset(ip);
      const user = result.user;
      const token = issueSessionToken(user.id);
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
          error: `登录失败次数过多，请 ${rate.retryAfterSec} 秒后再试 / Too many failed attempts`,
        });
      }
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const account = store.getUserByUsername(username);
      if (!account || !verifyPassword(password, account.password_hash)) {
        loginLimiter.recordFailure(ip);
        return sendJson(res, 401, { error: '用户名或密码错误 / Invalid username or password' });
      }
      if (account.status !== 'active') {
        return sendJson(res, 403, { error: '该账号已被停用，请联系主理人 / Account disabled' });
      }
      loginLimiter.reset(ip);
      store.touchUserLogin(account.id);
      const user = {
        id: Number(account.id),
        username: account.username,
        displayName: account.display_name || account.username,
        role: account.role === 'admin' ? 'admin' : 'member',
      };
      const token = issueSessionToken(user.id);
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
      const newUsername =
        user.role === 'admin' && body.username ? String(body.username).trim() : user.username;
      const newDisplayName = String(body.displayName || user.displayName || newUsername)
        .trim()
        .slice(0, 40);
      const newPassword = String(body.newPassword || '');

      const account = store.getUserById(user.id);
      if (!account || !verifyPassword(currentPassword, account.password_hash)) {
        return sendJson(res, 400, { error: '当前密码不正确 / Current password is incorrect' });
      }
      if (!isValidUsername(newUsername)) {
        return sendJson(res, 400, { error: '用户名格式不合法 / Invalid username format' });
      }
      if (newPassword.length < 8) {
        return sendJson(res, 400, { error: '新密码至少需要 8 位 / New password must be at least 8 characters' });
      }
      const conflict = store.getUserByUsername(newUsername);
      if (conflict && Number(conflict.id) !== user.id) {
        return sendJson(res, 409, { error: '用户名已被占用 / Username already taken' });
      }
      const updated = store.updateUserCredentials(user.id, {
        username: newUsername,
        displayName: newDisplayName,
        passwordHash: hashPassword(newPassword),
      });
      const token = issueSessionToken(updated.id);
      return sendJson(
        res,
        200,
        { ok: true, user: updated },
        { 'Set-Cookie': buildSessionCookie(token, isRequestHttps(req)) },
      );
    }

    // ---- 3.5 本地笔记本腾讯云 COS STS 临时凭证签发（任意已登录账号，按 user.id 严格目录隔离） ----
    if (method === 'GET' && pathname === '/api/vault/sts-info') {
      const user = requireAuth(req, res);
      if (!user) return;
      const cfg = resolveCosStsConfig();
      const userPrefix = `${cfg.basePrefix || 'stopless-vault'}/u/${user.id}`;
      return sendJson(res, 200, {
        configured: cfg.configured,
        bucket: cfg.configured ? cfg.bucket : '',
        region: cfg.configured ? cfg.region : '',
        userPrefix,
      });
    }

    if (method === 'POST' && pathname === '/api/vault/sts') {
      const user = requireAuth(req, res);
      if (!user) return;
      const cfg = resolveCosStsConfig();
      if (!cfg.configured) {
        return sendJson(res, 400, {
          error:
            '管理员尚未配置腾讯云 COS STS 服务，请先在后台「档案与设置」填写或改用自定义直连模式',
        });
      }
      const userPrefix = `${cfg.basePrefix || 'stopless-vault'}/u/${user.id}`;
      const creds = await issueTencentCosSts({
        secretId: cfg.secretId,
        secretKey: cfg.secretKey,
        bucket: cfg.bucket,
        region: cfg.region,
        userPrefix,
        userId: user.id,
        durationSeconds: 900,
      });
      return sendJson(res, 200, { ok: true, ...creds });
    }

    // ---- 4. 管理员 CRUD API (/api/admin/* — 严格校验 admin 角色) ----
    if (pathname.startsWith('/api/admin/')) {
      const user = requireAdmin(req, res);
      if (!user) return;

      // 概览：一次性获取全部管理数据（含草稿、图库、用户与邀请码）
      if (method === 'GET' && pathname === '/api/admin/overview') {
        return sendJson(res, 200, {
          user,
          engine: store.engine,
          profile: store.getProfile(),
          projects: store.listProjects(),
          notes: store.listNotes(true),
          timeline: store.getTimeline(),
          media: store.listMedia(),
          users: store.listUsers(),
          invites: store.listInviteCodes(),
        });
      }

      // ---- 邀请码管理 ----
      if (method === 'GET' && pathname === '/api/admin/invites') {
        return sendJson(res, 200, { invites: store.listInviteCodes() });
      }

      if (method === 'POST' && pathname === '/api/admin/invites') {
        const body = await readJsonBody(req);
        const count = Math.min(20, Math.max(1, Number(body.count || 1)));
        const maxUses = Math.min(100, Math.max(1, Number(body.maxUses || 1)));
        const note = String(body.note || '').trim().slice(0, 80);
        const expiresInDays =
          body.expiresInDays === null || body.expiresInDays === undefined || body.expiresInDays === ''
            ? null
            : Math.max(1, Number(body.expiresInDays));
        const expiresAt = expiresInDays
          ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString()
          : null;
        const created = store.createInviteCodes({
          count,
          note,
          maxUses,
          expiresAt,
          createdBy: user.id,
        });
        return sendJson(res, 201, {
          ok: true,
          created,
          invites: store.listInviteCodes(),
        });
      }

      if (method === 'POST' && /^\/api\/admin\/invites\/\d+\/revoke$/.test(pathname)) {
        const id = Number(pathname.split('/')[4]);
        const ok = store.revokeInviteCode(id);
        return sendJson(res, ok ? 200 : 404, { ok, invites: store.listInviteCodes() });
      }

      if (method === 'DELETE' && /^\/api\/admin\/invites\/\d+$/.test(pathname)) {
        const id = Number(pathname.split('/')[4]);
        const ok = store.deleteInviteCode(id);
        return sendJson(res, ok ? 200 : 404, { ok, invites: store.listInviteCodes() });
      }

      // ---- 成员账号管理 ----
      if (method === 'GET' && pathname === '/api/admin/users') {
        return sendJson(res, 200, { users: store.listUsers() });
      }

      if (method === 'PUT' && /^\/api\/admin\/users\/\d+$/.test(pathname)) {
        const id = Number(pathname.split('/')[4]);
        const target = store.getUserById(id);
        if (!target) return sendJson(res, 404, { error: 'User not found' });
        const body = await readJsonBody(req);
        if (id === user.id && body.status === 'disabled') {
          return sendJson(res, 400, { error: '不能停用当前主理人账号 / Cannot disable yourself' });
        }
        let passwordHash;
        if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
          if (body.newPassword.length < 8) {
            return sendJson(res, 400, { error: '重置密码至少需要 8 位 / Password must be 8+ chars' });
          }
          passwordHash = hashPassword(body.newPassword);
        }
        store.updateUserByAdmin(id, {
          status: body.status,
          displayName: body.displayName,
          passwordHash,
        });
        return sendJson(res, 200, { ok: true, users: store.listUsers() });
      }

      if (method === 'DELETE' && /^\/api\/admin\/users\/\d+$/.test(pathname)) {
        const id = Number(pathname.split('/')[4]);
        const target = store.getUserById(id);
        if (!target) return sendJson(res, 404, { error: 'User not found' });
        if (id === user.id || target.role === 'admin') {
          return sendJson(res, 400, { error: '不能删除主理人账号 / Cannot delete admin account' });
        }
        store.deleteUser(id);
        return sendJson(res, 200, { ok: true, users: store.listUsers() });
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

      // 腾讯云 COS STS 服务配置（密钥经 AES-256-GCM 静态加密存库，绝不向前端回传明文）
      if (method === 'GET' && pathname === '/api/admin/cos-config') {
        const cfg = resolveCosStsConfig();
        return sendJson(res, 200, {
          configured: cfg.configured,
          fromEnv: cfg.fromEnv,
          bucket: cfg.bucket,
          region: cfg.region,
          basePrefix: cfg.basePrefix,
          secretIdMasked: maskSecret(cfg.secretId),
          hasSecretKey: Boolean(cfg.secretKey),
        });
      }

      if (method === 'PUT' && pathname === '/api/admin/cos-config') {
        const body = await readJsonBody(req);
        const prev = store.getKv('cos_sts_config') || {};
        if (body.clear === true) {
          store.setKv('cos_sts_config', {});
          const cfg = resolveCosStsConfig();
          return sendJson(res, 200, {
            ok: true,
            configured: cfg.configured,
            fromEnv: cfg.fromEnv,
            bucket: cfg.bucket,
            region: cfg.region,
            basePrefix: cfg.basePrefix,
            secretIdMasked: maskSecret(cfg.secretId),
            hasSecretKey: Boolean(cfg.secretKey),
          });
        }
        const bucket = String(body.bucket ?? prev.bucket ?? '').trim();
        const region = String(body.region ?? prev.region ?? '').trim();
        const basePrefix = String(body.basePrefix ?? prev.basePrefix ?? 'stopless-vault')
          .trim()
          .replace(/^\/+/, '')
          .replace(/\/+$/, '');
        const secretId = body.secretId ? String(body.secretId).trim() : prev.secretId || '';
        const secretKeyEnc = body.secretKey
          ? encryptServerSecret(String(body.secretKey).trim(), secret)
          : prev.secretKeyEnc || '';
        store.setKv('cos_sts_config', {
          bucket,
          region,
          basePrefix: basePrefix || 'stopless-vault',
          secretId,
          secretKeyEnc,
        });
        const cfg = resolveCosStsConfig();
        return sendJson(res, 200, {
          ok: true,
          configured: cfg.configured,
          fromEnv: cfg.fromEnv,
          bucket: cfg.bucket,
          region: cfg.region,
          basePrefix: cfg.basePrefix,
          secretIdMasked: maskSecret(cfg.secretId),
          hasSecretKey: Boolean(cfg.secretKey),
        });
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

      if (method === 'DELETE' && pathname.startsWith('/api/admin/signals/')) {
        const id = Number(pathname.slice('/api/admin/signals/'.length));
        if (!Number.isInteger(id) || id <= 0) {
          return sendJson(res, 400, { error: 'Invalid signal id' });
        }
        const deleted = store.deleteSignal(id);
        return sendJson(res, deleted ? 200 : 404, { ok: deleted, signals: store.listSignals(24) });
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
    const { status, message } = publicErrorMessage(err);
    console.error('[StoplessCMS Error]', err);
    if (!res.headersSent) {
      sendJson(res, status, { error: message });
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(
    `[StoplessCMS] Listening on http://${HOST}:${PORT} | Storage: ${store.engine} (${store.dbPath}) | Static dist: ${SERVE_STATIC ? 'ON' : 'OFF'}`,
  );
});
