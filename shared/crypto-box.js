'use strict';
/*
 * رمزنگاری احرازشده AES-256-GCM برای داده‌های حساس در حالت ذخیره و فایل‌های پشتیبان.
 * کلید فقط از متغیر محیطی ARSLAN_ENCRYPTION_KEY خوانده می‌شود (هرگز در کد قرار نمی‌گیرد).
 */

const crypto = require('node:crypto');

function resolveKey(rawKey) {
  const src = String(rawKey || process.env.ARSLAN_ENCRYPTION_KEY || '').trim();
  if (!src || src.length < 16) return null;
  if (/^[0-9a-f]{64}$/i.test(src)) return Buffer.from(src, 'hex');
  return crypto.createHash('sha256').update(src, 'utf8').digest();
}

function encryptBuffer(buffer, rawKey) {
  const key = resolveKey(rawKey);
  if (!key) throw new Error('ARSLAN_ENCRYPTION_KEY is not configured (min 16 chars or 64 hex chars).');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('ADG1', 'ascii'), iv, tag, encrypted]);
}

function decryptBuffer(payload, rawKey) {
  const key = resolveKey(rawKey);
  if (!key) throw new Error('ARSLAN_ENCRYPTION_KEY is not configured.');
  if (!Buffer.isBuffer(payload) || payload.length < 32 || payload.subarray(0, 4).toString('ascii') !== 'ADG1') {
    throw new Error('Invalid encrypted payload format.');
  }
  const iv = payload.subarray(4, 16);
  const tag = payload.subarray(16, 32);
  const ciphertext = payload.subarray(32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function encryptText(plain, rawKey) {
  return encryptBuffer(Buffer.from(String(plain), 'utf8'), rawKey).toString('base64url');
}

function decryptText(encoded, rawKey) {
  return decryptBuffer(Buffer.from(String(encoded), 'base64url'), rawKey).toString('utf8');
}

module.exports = { resolveKey, encryptBuffer, decryptBuffer, encryptText, decryptText };
