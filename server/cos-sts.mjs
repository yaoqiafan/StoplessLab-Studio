import crypto from 'node:crypto';

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key, msg, encoding) {
  const h = crypto.createHmac('sha256', key).update(msg);
  return encoding ? h.digest(encoding) : h.digest();
}

/**
 * 使用服务端持久化密钥对敏感 COS SecretKey 进行静态落盘加密（AES-256-GCM）
 */
export function encryptServerSecret(plaintext, masterSecret) {
  if (!plaintext) return '';
  const key = crypto.createHash('sha256').update(`cos-cfg:${masterSecret}`).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptServerSecret(ciphertext, masterSecret) {
  if (!ciphertext || typeof ciphertext !== 'string') return '';
  if (!ciphertext.startsWith('v1:')) return ciphertext;
  const parts = ciphertext.split(':');
  if (parts.length !== 4) return '';
  const key = crypto.createHash('sha256').update(`cos-cfg:${masterSecret}`).digest();
  const iv = Buffer.from(parts[1], 'hex');
  const tag = Buffer.from(parts[2], 'hex');
  const data = Buffer.from(parts[3], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function maskSecret(val) {
  if (!val) return '';
  if (val.length <= 8) return '••••••••';
  return `${val.slice(0, 4)}••••••${val.slice(-4)}`;
}

/**
 * 从腾讯云 COS Bucket 名称（如 stopless-1250000000）解析 AppId
 */
export function extractCosAppId(bucket) {
  const match = String(bucket || '').trim().match(/-(\d{6,})$/);
  return match ? match[1] : null;
}

/**
 * 零第三方依赖调用腾讯云 STS GetFederationToken（TC3-HMAC-SHA256 签名 V3）
 * 严格按用户隔离资源前缀，仅授予 15 分钟单目录读写权限
 */
export async function issueTencentCosSts({
  secretId,
  secretKey,
  bucket,
  region,
  userPrefix,
  userId,
  durationSeconds = 900,
}) {
  const cleanBucket = String(bucket || '').trim();
  const cleanRegion = String(region || '').trim();
  const appId = extractCosAppId(cleanBucket);
  if (!appId) {
    throw Object.assign(new Error('COS 存储桶名称须包含 AppId 后缀（例如 mybucket-1250000000）'), {
      statusCode: 400,
    });
  }
  const cleanPrefix = String(userPrefix || '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  if (!cleanPrefix) {
    throw Object.assign(new Error('无效的用户同步前缀'), { statusCode: 400 });
  }

  const policy = {
    version: '2.0',
    statement: [
      {
        effect: 'allow',
        action: [
          'name/cos:GetObject',
          'name/cos:PutObject',
          'name/cos:DeleteObject',
          'name/cos:HeadObject',
        ],
        resource: [
          `qcs::cos:${cleanRegion}:uid/${appId}:${cleanBucket}/${cleanPrefix}/*`,
        ],
      },
    ],
  };

  const payload = JSON.stringify({
    Name: `stopless-u${userId}`.slice(0, 32),
    Policy: encodeURIComponent(JSON.stringify(policy)),
    DurationSeconds: Math.min(7200, Math.max(900, Number(durationSeconds || 900))),
  });

  const host = 'sts.tencentcloudapi.com';
  const service = 'sts';
  const action = 'GetFederationToken';
  const version = '2018-08-13';
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);

  const canonicalHeaders = `content-type:application/json; charset=utf-8\nhost:${host}\nx-tc-action:${action.toLowerCase()}\n`;
  const signedHeaders = 'content-type;host;x-tc-action';
  const canonicalRequest = [
    'POST',
    '/',
    '',
    canonicalHeaders,
    signedHeaders,
    sha256Hex(payload),
  ].join('\n');

  const credentialScope = `${date}/${service}/tc3_request`;
  const stringToSign = [
    'TC3-HMAC-SHA256',
    String(timestamp),
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const secretDate = hmacSha256(`TC3${secretKey}`, date);
  const secretService = hmacSha256(secretDate, service);
  const secretSigning = hmacSha256(secretService, 'tc3_request');
  const signature = hmacSha256(secretSigning, stringToSign, 'hex');

  const authorization = `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(`https://${host}/`, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Type': 'application/json; charset=utf-8',
      Host: host,
      'X-TC-Action': action,
      'X-TC-Version': version,
      'X-TC-Timestamp': String(timestamp),
      'X-TC-Region': cleanRegion,
    },
    body: payload,
  });

  const data = await res.json();
  const resp = data?.Response;
  if (!res.ok || resp?.Error) {
    const code = resp?.Error?.Code || `HTTP_${res.status}`;
    const msg = resp?.Error?.Message || 'Tencent Cloud STS request failed';
    // 腾讯云返回的错误码与说明对管理员排查配置有用，不含密钥，允许原样返回
    throw Object.assign(new Error(`腾讯云 STS 签发失败 (${code}): ${msg}`), {
      statusCode: 502,
      expose: true,
    });
  }

  return {
    tmpSecretId: resp.Credentials.TmpSecretId,
    tmpSecretKey: resp.Credentials.TmpSecretKey,
    sessionToken: resp.Credentials.Token,
    startTime: timestamp,
    expiredTime: resp.ExpiredTime,
    bucket: cleanBucket,
    region: cleanRegion,
    prefix: cleanPrefix,
  };
}
