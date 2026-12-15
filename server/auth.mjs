import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SESSION_COOKIE_NAME = 'stopless_admin_session';
const SESSION_TTL_SEC = 60 * 60 * 24 * 7; // 7 days

/**
 * 持久化签名密钥（优先读取 JWT_SECRET 环境变量，否则自动生成写入 DATA_DIR/.session-secret）
 */
export function loadOrCreateSecret(dataDir) {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 24) {
    return process.env.JWT_SECRET;
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const secretFile = path.join(dataDir, '.session-secret');
  if (fs.existsSync(secretFile)) {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signSessionToken(payload, secret) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const body = base64UrlEncode(
    JSON.stringify({
      ...payload,
      iat: now,
      exp: now + SESSION_TTL_SEC,
    }),
  );
  const data = `${header}.${body}`;
  const sig = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${data}.${sig}`;
}

export function verifySessionToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const data = `${header}.${body}`;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(body));
    const now = Math.floor(Date.now() / 1000);
    if (typeof parsed.exp !== 'number' || parsed.exp < now) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map[k] = decodeURIComponent(v);
  }
  return map;
}

export function buildSessionCookie(token, isHttps) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SEC}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearCookie(isHttps) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

/**
 * 轻量内存登录防爆破限流（15 分钟内单 IP 最多允许 8 次失败）
 */
export function createRateLimiter({ maxAttempts = 8, windowMs = 15 * 60 * 1000 } = {}) {
  const records = new Map();

  const cleanup = () => {
    const now = Date.now();
    for (const [ip, rec] of records.entries()) {
      if (rec.resetAt <= now) records.delete(ip);
    }
  };

  return {
    check(ip) {
      cleanup();
      const rec = records.get(ip);
      if (!rec) return { allowed: true, remaining: maxAttempts };
      if (rec.count >= maxAttempts) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSec: Math.max(1, Math.ceil((rec.resetAt - Date.now()) / 1000)),
        };
      }
      return { allowed: true, remaining: maxAttempts - rec.count };
    },
    recordFailure(ip) {
      const now = Date.now();
      const rec = records.get(ip);
      if (!rec || rec.resetAt <= now) {
        records.set(ip, { count: 1, resetAt: now + windowMs });
      } else {
        rec.count += 1;
      }
    },
    reset(ip) {
      records.delete(ip);
    },
  };
}

/**
 * 解析反向代理信任配置（TRUST_PROXY 环境变量）
 * - 未设置：只信任本机回环地址上的代理（nginx / Caddy 与 Node 同机部署的默认情况）
 * - "false" / "0" / "off"：不信任任何转发头，直接使用 TCP 对端地址
 * - "true"：信任任意对端（仅在 Node 端口不对公网开放时使用）
 * - 逗号分隔的 IP 列表：只信任这些代理地址
 */
export function parseTrustProxy(value) {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return { mode: 'list', addrs: new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']) };
  if (raw === 'false' || raw === '0' || raw === 'off' || raw === 'no') return { mode: 'none' };
  if (raw === 'true' || raw === '1' || raw === 'all') return { mode: 'all' };
  const addrs = new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  return { mode: 'list', addrs };
}

export function isTrustedProxy(remoteAddress, trust) {
  if (!trust || trust.mode === 'none') return false;
  if (trust.mode === 'all') return true;
  const addr = String(remoteAddress || '').toLowerCase();
  if (trust.addrs.has(addr)) return true;
  // IPv4-mapped IPv6 形式与纯 IPv4 互相匹配
  if (addr.startsWith('::ffff:') && trust.addrs.has(addr.slice(7))) return true;
  return false;
}

/**
 * 获取真实客户端 IP。只有当 TCP 对端是受信任代理时才读取 X-Forwarded-For，
 * 且取最右侧一项（由离 Node 最近的代理写入），客户端自己伪造的值只会出现在左侧。
 */
export function resolveClientIp(req, trust) {
  const remote = req.socket?.remoteAddress || 'unknown';
  if (!isTrustedProxy(remote, trust)) return remote;
  const fwd = req.headers?.['x-forwarded-for'];
  const header = Array.isArray(fwd) ? fwd.join(',') : fwd;
  if (typeof header === 'string' && header.length > 0) {
    const parts = header
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return remote;
}

/** 只有受信任代理传来的 X-Forwarded-Proto 才算数 */
export function resolveRequestHttps(req, trust, cookieSecureEnv) {
  if (cookieSecureEnv === 'true') return true;
  if (cookieSecureEnv === 'false') return false;
  if (req.socket?.encrypted) return true;
  if (!isTrustedProxy(req.socket?.remoteAddress, trust)) return false;
  return req.headers?.['x-forwarded-proto'] === 'https';
}

/**
 * 密码指纹：写进会话令牌，密码一改，旧令牌（包括其他设备上的）全部失效。
 * 用 HMAC 而不是直接截取哈希，令牌里不会泄露任何密码哈希信息。
 */
export function passwordFingerprint(passwordHash, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(`pwv:${String(passwordHash || '')}`)
    .digest('base64url')
    .slice(0, 22);
}

export function tokenMatchesPassword(payload, passwordHash, secret) {
  if (!payload || typeof payload.pwv !== 'string') return false;
  const expected = Buffer.from(passwordFingerprint(passwordHash, secret));
  const actual = Buffer.from(payload.pwv);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/**
 * 首次初始化口令：还没有管理员时，/api/auth/setup 需要提交此口令，
 * 防止站点刚上线时被路过的访客抢先注册主理人账号。
 * 优先使用 SETUP_TOKEN 环境变量（至少 16 位），否则生成并写入 data/.setup-token（权限 600）。
 */
export function loadOrCreateSetupToken(dataDir, envToken = process.env.SETUP_TOKEN) {
  if (typeof envToken === 'string' && envToken.trim().length >= 16) {
    return { token: envToken.trim(), source: 'env', file: null };
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, '.setup-token');
  if (fs.existsSync(file)) {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length >= 16) return { token: existing, source: 'file', file };
  }
  const generated = crypto.randomBytes(12).toString('hex');
  fs.writeFileSync(file, `${generated}\n`, { mode: 0o600 });
  return { token: generated, source: 'file', file };
}

export function setupTokenMatches(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected) return false;
  const a = crypto.createHash('sha256').update(provided.trim()).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/** 对外错误信息：4xx（或显式标记 expose 的）原样返回，其余只返回通用文字，细节留在服务端日志里 */
export function publicErrorMessage(err) {
  const status = Number(err?.statusCode) || 500;
  const exposable = (status >= 400 && status < 500) || err?.expose === true;
  if (status >= 400 && exposable && typeof err?.message === 'string' && err.message) {
    return { status, message: err.message };
  }
  return { status: status >= 400 ? status : 500, message: 'Internal Server Error' };
}
