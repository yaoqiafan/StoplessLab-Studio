/**
 * 极简零依赖腾讯云 COS XML API V5 浏览器直连客户端（< 3 KB）
 * 同时兼容：
 * - 模式 A：后端签发的 15 分钟 STS 临时凭证（带 x-cos-security-token）
 * - 模式 B：用户浏览器本地自填的子账号 SecretId / SecretKey
 */
export interface CosSessionCreds {
  bucket: string;
  region: string;
  prefix: string;
  secretId: string;
  secretKey: string;
  sessionToken?: string;
}

const textEnc = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha1Hex(str: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', textEnc.encode(str));
  return toHex(digest);
}

async function hmacSha1Hex(keyStr: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEnc.encode(keyStr),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, textEnc.encode(msg));
  return toHex(sig);
}

function encodeCosPath(objectKey: string): string {
  return (
    '/' +
    objectKey
      .replace(/^\/+/, '')
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/')
  );
}

function buildCosHost(bucket: string, region: string): string {
  return `${bucket.trim()}.cos.${region.trim()}.myqcloud.com`;
}

async function signCosV5(
  method: string,
  objectKey: string,
  creds: CosSessionCreds,
): Promise<{ url: string; headers: Record<string, string> }> {
  const host = buildCosHost(creds.bucket, creds.region);
  // 请求 URL 使用编码后的路径；签名串中的 HttpURI 按 COS 规范使用未编码的原始路径（与官方 SDK 一致），
  // 否则前缀含中文或空格时会签名不匹配（403 SignatureDoesNotMatch）
  const pathname = encodeCosPath(objectKey);
  const rawPathname = '/' + objectKey.replace(/^\/+/, '');
  const now = Math.floor(Date.now() / 1000);
  const keyTime = `${now - 60};${now + 600}`;

  // 严格按腾讯云 COS V5 规范按字典序拼接签名头
  const headerEntries: Array<[string, string]> = [['host', host]];
  const fetchHeaders: Record<string, string> = {};
  if (creds.sessionToken) {
    headerEntries.push(['x-cos-security-token', creds.sessionToken]);
    fetchHeaders['x-cos-security-token'] = creds.sessionToken;
  }
  headerEntries.sort((a, b) => a[0].localeCompare(b[0]));

  const headerList = headerEntries.map(([k]) => k).join(';');
  const httpHeaders = headerEntries
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');

  const httpString = `${method.toLowerCase()}\n${rawPathname}\n\n${httpHeaders}\n`;
  const signKey = await hmacSha1Hex(creds.secretKey, keyTime);
  const stringToSign = `sha1\n${keyTime}\n${await sha1Hex(httpString)}\n`;
  const signature = await hmacSha1Hex(signKey, stringToSign);

  const authorization = [
    'q-sign-algorithm=sha1',
    `q-ak=${creds.secretId}`,
    `q-sign-time=${keyTime}`,
    `q-key-time=${keyTime}`,
    `q-header-list=${headerList}`,
    'q-url-param-list=',
    `q-signature=${signature}`,
  ].join('&');

  fetchHeaders.Authorization = authorization;
  return {
    url: `https://${host}${pathname}`,
    headers: fetchHeaders,
  };
}

function fullKey(creds: CosSessionCreds, relKey: string): string {
  const base = creds.prefix.replace(/^\/+/, '').replace(/\/+$/, '');
  const cleanRel = relKey.replace(/^\/+/, '');
  return base ? `${base}/${cleanRel}` : cleanRel;
}

export function createCosClient(creds: CosSessionCreds) {
  return {
    async getObject(relKey: string): Promise<ArrayBuffer | null> {
      const key = fullKey(creds, relKey);
      const { url, headers } = await signCosV5('GET', key, creds);
      let res: Response;
      try {
        res = await fetch(url, { method: 'GET', headers, mode: 'cors', cache: 'no-store' });
      } catch {
        throw new Error(
          '无法连接腾讯云 COS：请检查存储桶 CORS 跨域规则是否放行当前域名，以及桶名/地域是否填写正确',
        );
      }
      if (res.status === 404) return null;
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`COS 读取失败 (HTTP ${res.status}): ${text.slice(0, 140)}`);
      }
      return res.arrayBuffer();
    },

    async putObject(relKey: string, body: Uint8Array<ArrayBuffer>): Promise<void> {
      const key = fullKey(creds, relKey);
      const { url, headers } = await signCosV5('PUT', key, creds);
      let res: Response;
      try {
        res = await fetch(url, {
          method: 'PUT',
          headers: {
            ...headers,
            'Content-Type': 'application/octet-stream',
          },
          body,
          mode: 'cors',
        });
      } catch {
        throw new Error(
          '无法上传到腾讯云 COS：请确认存储桶 CORS 允许 PUT/GET/DELETE 且放行 Authorization 与 x-cos-security-token 头部',
        );
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`COS 写入失败 (HTTP ${res.status}): ${text.slice(0, 140)}`);
      }
    },

    async deleteObject(relKey: string): Promise<void> {
      const key = fullKey(creds, relKey);
      const { url, headers } = await signCosV5('DELETE', key, creds);
      let res: Response;
      try {
        res = await fetch(url, { method: 'DELETE', headers, mode: 'cors' });
      } catch {
        throw new Error('无法连接腾讯云 COS 删除对象：请检查网络与存储桶 CORS 是否放行 DELETE');
      }
      if (!res.ok && res.status !== 404) {
        throw new Error(`COS 删除失败 (HTTP ${res.status})`);
      }
    },
  };
}
