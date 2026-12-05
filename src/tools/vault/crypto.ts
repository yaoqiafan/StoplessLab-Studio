/**
 * 零知识端到端加密引擎（浏览器原生 Web Crypto API）
 * 算法：PBKDF2 (SHA-256, 200,000 次迭代) -> AES-256-GCM
 * 二进制封装：[4B magic "SLV1"] [16B salt] [12B iv] [ciphertext + 16B auth tag]
 * 云端（无论是网站还是腾讯云 COS）均只能看到无法还原的随机密文。
 */
const MAGIC = new Uint8Array([0x53, 0x4c, 0x56, 0x31]); // "SLV1"
const PBKDF2_ITERATIONS = 200_000;

const enc = new TextEncoder();
const dec = new TextDecoder();

/**
 * 一次同步内的派生密钥缓存：PBKDF2 20 万次迭代在手机上单次约 0.1~0.3 秒，
 * 原实现每个文件都重新派生，几百篇笔记的同步要好几分钟。
 * - 加密：同一次同步复用一个随机 salt（每个文件仍使用独立随机 IV，AES-GCM 安全性不受影响）
 * - 解密：按 salt 缓存派生结果
 * 密文格式保持 SLV1 不变，新旧版本互相兼容。同步结束后调用 clearCryptoSession() 清空。
 */
const keyCache = new Map<string, Promise<CryptoKey>>();
let sessionSalt: { passphrase: string; salt: Uint8Array<ArrayBuffer> } | null = null;

function toHexStr(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function getCachedKey(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const cacheKey = `${toHexStr(salt)}:${passphrase}`;
  let p = keyCache.get(cacheKey);
  if (!p) {
    if (keyCache.size >= 64) keyCache.clear();
    p = deriveAesKey(passphrase, salt);
    keyCache.set(cacheKey, p);
    p.catch(() => keyCache.delete(cacheKey));
  }
  return p;
}

export function clearCryptoSession(): void {
  keyCache.clear();
  sessionSalt = null;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBytesPayload(
  plainBytes: Uint8Array<ArrayBuffer>,
  passphrase: string,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('请先输入至少 4 位端到端加密同步口令');
  }
  if (!sessionSalt || sessionSalt.passphrase !== passphrase) {
    const freshSalt = new Uint8Array(new ArrayBuffer(16));
    crypto.getRandomValues(freshSalt);
    sessionSalt = { passphrase, salt: freshSalt };
  }
  const salt = sessionSalt.salt;
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(iv);

  const key = await getCachedKey(passphrase, salt);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);
  const cipherBytes = new Uint8Array(cipherBuf);

  const out = new Uint8Array(new ArrayBuffer(4 + 16 + 12 + cipherBytes.length));
  out.set(MAGIC, 0);
  out.set(salt, 4);
  out.set(iv, 20);
  out.set(cipherBytes, 32);
  return out;
}

export async function decryptBytesPayload(
  buffer: ArrayBuffer | Uint8Array,
  passphrase: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length < 48) {
    throw new Error('远端加密数据格式损坏');
  }
  for (let i = 0; i < 4; i++) {
    if (bytes[i] !== MAGIC[i]) {
      throw new Error('远端文件不是有效的 StoplessVault 密文');
    }
  }
  const salt = new Uint8Array(new ArrayBuffer(16));
  salt.set(bytes.subarray(4, 20));
  const iv = new Uint8Array(new ArrayBuffer(12));
  iv.set(bytes.subarray(20, 32));
  const ciphertext = new Uint8Array(new ArrayBuffer(bytes.length - 32));
  ciphertext.set(bytes.subarray(32));

  const key = await getCachedKey(passphrase, salt);
  try {
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    const out = new Uint8Array(new ArrayBuffer(plainBuf.byteLength));
    out.set(new Uint8Array(plainBuf));
    return out;
  } catch {
    throw new Error('解密失败：同步加密口令不正确（或密文已损坏）');
  }
}

export async function encryptJsonPayload(data: unknown, passphrase: string): Promise<Uint8Array<ArrayBuffer>> {
  const raw = enc.encode(JSON.stringify(data));
  const plain = new Uint8Array(new ArrayBuffer(raw.byteLength));
  plain.set(raw);
  return encryptBytesPayload(plain, passphrase);
}

export async function decryptJsonPayload<T>(
  buffer: ArrayBuffer | Uint8Array,
  passphrase: string,
): Promise<T> {
  const plainBytes = await decryptBytesPayload(buffer, passphrase);
  return JSON.parse(dec.decode(plainBytes)) as T;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
