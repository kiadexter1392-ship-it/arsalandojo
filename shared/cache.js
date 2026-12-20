'use strict';
/*
 * کش سبک و محدود در حافظه با انقضای TTL برای پاسخ‌های عمومی و پرتکرار
 * (برای استقرار چندسروری می‌توانید Redis را در لایهٔ زیرساخت با REDIS_URL فعال کنید).
 */

const MAX_ENTRIES = 500;
const store = new Map();

function get(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

function set(key, value, ttlMs = 30000) {
  const now = Date.now();
  if (store.size >= MAX_ENTRIES) {
    for (const [k, v] of store) {
      if (now > v.expiresAt) store.delete(k);
    }
    if (store.size >= MAX_ENTRIES) {
      const firstKey = store.keys().next().value;
      if (firstKey !== undefined) store.delete(firstKey);
    }
  }
  store.set(key, { value, expiresAt: now + Math.max(1000, ttlMs) });
}

function del(key) {
  store.delete(key);
}

function clearByPrefix(prefix) {
  for (const k of store.keys()) {
    if (k.startsWith(prefix)) store.delete(k);
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of store) {
    if (now > v.expiresAt) store.delete(k);
  }
}, 60000).unref();

module.exports = { get, set, del, clearByPrefix };
