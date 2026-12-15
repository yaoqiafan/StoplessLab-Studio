import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clearCryptoSession,
  decryptBytesPayload,
  decryptJsonPayload,
  encryptBytesPayload,
  encryptJsonPayload,
  sha256Hex,
} from '../../src/tools/vault/crypto.ts';

test('JSON round-trips through the SLV1 envelope', async () => {
  const data = { title: '笔记', tags: ['a'], n: 1 };
  const box = await encryptJsonPayload(data, 'pass-1234');
  assert.deepEqual(Array.from(box.subarray(0, 4)), [0x53, 0x4c, 0x56, 0x31]);
  assert.deepEqual(await decryptJsonPayload(box, 'pass-1234'), data);
  clearCryptoSession();
});

test('a wrong passphrase or a tampered byte fails to decrypt', async () => {
  const plain = new Uint8Array(new ArrayBuffer(5));
  plain.set([1, 2, 3, 4, 5]);
  const box = await encryptBytesPayload(plain, 'right-pass');
  await assert.rejects(decryptBytesPayload(box, 'wrong-pass'), /口令不正确/);
  const tampered = box.slice();
  tampered[tampered.length - 1] ^= 1;
  await assert.rejects(decryptBytesPayload(tampered, 'right-pass'), /口令不正确/);
  clearCryptoSession();
});

test('each file gets its own IV, and a new session gets a new salt', async () => {
  const plain = new Uint8Array(new ArrayBuffer(3));
  const a = await encryptBytesPayload(plain, 'pass-1234');
  const b = await encryptBytesPayload(plain, 'pass-1234');
  assert.deepEqual(a.subarray(4, 20), b.subarray(4, 20), 'salt is shared inside one sync');
  assert.notDeepEqual(a.subarray(20, 32), b.subarray(20, 32), 'IV differs per file');
  clearCryptoSession();
  const c = await encryptBytesPayload(plain, 'pass-1234');
  assert.notDeepEqual(a.subarray(4, 20), c.subarray(4, 20), 'salt changes after the session ends');
  clearCryptoSession();
});

test('rejects short passphrases, short buffers and foreign files', async () => {
  await assert.rejects(encryptBytesPayload(new Uint8Array(new ArrayBuffer(1)), 'abc'), /至少 4 位/);
  await assert.rejects(decryptBytesPayload(new Uint8Array(10), 'pass-1234'), /格式损坏/);
  await assert.rejects(decryptBytesPayload(new Uint8Array(64), 'pass-1234'), /不是有效/);
});

test('sha256Hex matches a known vector', async () => {
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
