// 启动一个真实的 CMS 进程（临时数据目录），通过 HTTP 验证认证与限流行为
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let dataDir;
let child;
let base;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(url, ms = 15000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try {
      const r = await fetch(`${url}/api/health`);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('CMS did not start');
}

const cookieOf = (res) => (res.headers.get('set-cookie') || '').split(';')[0];
const post = (p, body, headers = {}) =>
  fetch(`${base}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slab-api-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir };
  delete env.ADMIN_PASSWORD;
  delete env.SETUP_TOKEN;
  delete env.TRUST_PROXY;
  child = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server/index.mjs')], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => {});
  child.stdout.on('data', () => {});
  await waitForHealth(base);
});

after(() => {
  child?.kill();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

test('first-time setup needs the setup token, then locks', async () => {
  const tokenFile = path.join(dataDir, '.setup-token');
  assert.ok(fs.existsSync(tokenFile), 'token file is created while no admin exists');
  const token = fs.readFileSync(tokenFile, 'utf8').trim();

  const noToken = await post('/api/auth/setup', { username: 'owner', password: 'password-123' });
  assert.equal(noToken.status, 403);
  const wrong = await post('/api/auth/setup', { username: 'owner', password: 'password-123', setupToken: 'x'.repeat(24) });
  assert.equal(wrong.status, 403);

  const ok = await post('/api/auth/setup', { username: 'owner', password: 'password-123', setupToken: token });
  assert.equal(ok.status, 201);
  assert.ok(!fs.existsSync(tokenFile), 'token file is removed after setup');

  const again = await post('/api/auth/setup', { username: 'other', password: 'password-123', setupToken: token });
  assert.equal(again.status, 409);
});

test('changing the password signs out other sessions', async () => {
  const a = cookieOf(await post('/api/auth/login', { username: 'owner', password: 'password-123' }));
  const b = cookieOf(await post('/api/auth/login', { username: 'owner', password: 'password-123' }));
  assert.ok(a && b);

  const status = async (cookie) =>
    (await (await fetch(`${base}/api/auth/status`, { headers: { cookie } })).json()).authenticated;
  assert.equal(await status(b), true);

  const changed = await post(
    '/api/auth/change-password',
    { currentPassword: 'password-123', newPassword: 'password-456' },
    { cookie: a },
  );
  assert.equal(changed.status, 200);
  const c = cookieOf(changed);

  assert.equal(await status(b), false, 'other device is signed out');
  assert.equal(await status(a), false, 'old cookie on this device is replaced');
  assert.equal(await status(c), true, 'the new cookie works');
});

test('a spoofed X-Forwarded-For cannot dodge the login limit', async () => {
  let last;
  for (let i = 0; i < 9; i += 1) {
    last = await post(
      '/api/auth/login',
      { username: 'owner', password: 'wrong-password' },
      { 'X-Forwarded-For': `10.9.${i}.1, 198.51.100.77` },
    );
  }
  assert.equal(last.status, 429);
  const other = await post(
    '/api/auth/login',
    { username: 'owner', password: 'password-456' },
    { 'X-Forwarded-For': '198.51.100.78' },
  );
  assert.equal(other.status, 200, 'a different client is not blocked');
});

test('malformed URLs get 400 and errors do not leak internals', async () => {
  const bad = await fetch(`${base}/api/%E0%A4%A`);
  assert.equal(bad.status, 400);
  const badJson = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{not json',
  });
  assert.equal(badJson.status, 400);
  assert.match((await badJson.json()).error, /Invalid JSON/);
});
