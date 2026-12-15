import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  createRateLimiter,
  hashPassword,
  loadOrCreateSetupToken,
  parseTrustProxy,
  passwordFingerprint,
  publicErrorMessage,
  resolveClientIp,
  resolveRequestHttps,
  setupTokenMatches,
  signSessionToken,
  tokenMatchesPassword,
  verifyPassword,
  verifySessionToken,
} from '../../server/auth.mjs';

const fakeReq = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });

test('password hash round-trips and rejects wrong passwords', () => {
  const h = hashPassword('correct horse');
  assert.ok(verifyPassword('correct horse', h));
  assert.ok(!verifyPassword('wrong horse', h));
  assert.ok(!verifyPassword('x', 'not-a-hash'));
  assert.ok(!verifyPassword('x', undefined));
});

test('session tokens verify, and reject tampering and other secrets', () => {
  const secret = 's'.repeat(40);
  const token = signSessionToken({ sub: 1, role: 'admin' }, secret);
  assert.equal(verifySessionToken(token, secret).sub, 1);
  assert.equal(verifySessionToken(token, 'x'.repeat(40)), null);
  const [h, b, s] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ sub: 2, role: 'admin', exp: 9e9 })).toString('base64url');
  assert.equal(verifySessionToken(`${h}.${forged}.${s}`, secret), null);
  assert.equal(verifySessionToken(`${h}.${b}`, secret), null);
  assert.equal(verifySessionToken(null, secret), null);
});

test('password fingerprint changes with the password hash', () => {
  const secret = 'k'.repeat(40);
  const h1 = hashPassword('first-password');
  const h2 = hashPassword('second-password');
  const payload = { pwv: passwordFingerprint(h1, secret) };
  assert.ok(tokenMatchesPassword(payload, h1, secret));
  assert.ok(!tokenMatchesPassword(payload, h2, secret));
  assert.ok(!tokenMatchesPassword({}, h1, secret), 'tokens without pwv are rejected');
  assert.ok(!payload.pwv.includes(h1.split('$')[2].slice(0, 8)), 'fingerprint does not leak the hash');
});

test('client IP ignores X-Forwarded-For from untrusted peers', () => {
  const trust = parseTrustProxy(undefined);
  assert.equal(resolveClientIp(fakeReq('203.0.113.9', { 'x-forwarded-for': '1.1.1.1' }), trust), '203.0.113.9');
});

test('client IP takes the rightmost X-Forwarded-For entry from a local proxy', () => {
  const trust = parseTrustProxy('');
  const req = fakeReq('127.0.0.1', { 'x-forwarded-for': '6.6.6.6, 198.51.100.7' });
  assert.equal(resolveClientIp(req, trust), '198.51.100.7');
  assert.equal(resolveClientIp(fakeReq('::ffff:127.0.0.1', { 'x-forwarded-for': '198.51.100.8' }), trust), '198.51.100.8');
  assert.equal(resolveClientIp(fakeReq('::1'), trust), '::1');
});

test('TRUST_PROXY accepts off, all and an address list', () => {
  const req = fakeReq('10.0.0.2', { 'x-forwarded-for': '198.51.100.7' });
  assert.equal(resolveClientIp(fakeReq('127.0.0.1', { 'x-forwarded-for': '9.9.9.9' }), parseTrustProxy('off')), '127.0.0.1');
  assert.equal(resolveClientIp(req, parseTrustProxy('true')), '198.51.100.7');
  assert.equal(resolveClientIp(req, parseTrustProxy('10.0.0.2, 10.0.0.3')), '198.51.100.7');
  assert.equal(resolveClientIp(req, parseTrustProxy('10.0.0.3')), '10.0.0.2');
});

test('X-Forwarded-Proto only counts from a trusted proxy', () => {
  const trust = parseTrustProxy('');
  const h = { 'x-forwarded-proto': 'https' };
  assert.equal(resolveRequestHttps(fakeReq('127.0.0.1', h), trust), true);
  assert.equal(resolveRequestHttps(fakeReq('203.0.113.9', h), trust), false);
  assert.equal(resolveRequestHttps(fakeReq('203.0.113.9', h), trust, 'true'), true);
  assert.equal(resolveRequestHttps(fakeReq('127.0.0.1', h), trust, 'false'), false);
});

test('setup token comes from env, or is created once in the data dir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slab-setup-'));
  try {
    assert.equal(loadOrCreateSetupToken(dir, 'a-long-enough-env-token').source, 'env');
    const first = loadOrCreateSetupToken(dir, 'short');
    assert.equal(first.source, 'file');
    assert.ok(first.token.length >= 16);
    assert.equal((fs.statSync(first.file).mode & 0o777).toString(8), '600');
    assert.equal(loadOrCreateSetupToken(dir, undefined).token, first.token);
    assert.ok(setupTokenMatches(` ${first.token} `, first.token));
    assert.ok(!setupTokenMatches('nope', first.token));
    assert.ok(!setupTokenMatches('', ''));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('public error messages hide server-side details', () => {
  assert.deepEqual(publicErrorMessage(new Error('ENOENT /var/lib/secret')), {
    status: 500,
    message: 'Internal Server Error',
  });
  assert.deepEqual(publicErrorMessage(Object.assign(new Error('Bad JSON'), { statusCode: 400 })), {
    status: 400,
    message: 'Bad JSON',
  });
  assert.deepEqual(
    publicErrorMessage(Object.assign(new Error('STS failed (X)'), { statusCode: 502, expose: true })),
    { status: 502, message: 'STS failed (X)' },
  );
});

test('rate limiter blocks after max failures and resets', () => {
  const rl = createRateLimiter({ maxAttempts: 2, windowMs: 60_000 });
  assert.ok(rl.check('a').allowed);
  rl.recordFailure('a');
  rl.recordFailure('a');
  assert.equal(rl.check('a').allowed, false);
  assert.ok(rl.check('b').allowed);
  rl.reset('a');
  assert.ok(rl.check('a').allowed);
});
