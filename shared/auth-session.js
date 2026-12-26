'use strict';
const db = require('./db');
const { DAY_SECONDS, lifetimeSeconds } = require('./session-policy');
const restored = new WeakMap();

const REAUTH_TTL_MS = 15 * 60 * 1000;

function cookieOptions(name, site, expires) {
  return { name, sameSite: site === 'admin' ? 'Strict' : 'Lax',
    maxAgeSeconds: lifetimeSeconds(site), expires: new Date(expires).toUTCString() };
}

function requestMeta(ctx) {
  const req = ctx && ctx.req;
  const ua = req && req.headers ? String(req.headers['user-agent'] || '').slice(0, 300) : '';
  const xff = req && req.headers ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
  const remote = req && req.socket ? String(req.socket.remoteAddress || '').trim() : '';
  return { userAgent: ua, ip: xff || remote || '' };
}

function signIn(ctx, userId, site, cookieName) {
  // Each browser receives its own random server-side session. Signing in on another
  // device does not revoke this one; logout only revokes the cookie presented there.
  const session = db.createSession(userId, site, lifetimeSeconds(site) / DAY_SECONDS, requestMeta(ctx));
  db.destroySession(ctx.cookies[cookieName]);
  ctx.setCookie(session.token, cookieOptions(cookieName, site, session.expires));
  return session;
}

function restore(ctx, cookieName, site, accepts) {
  let cache = restored.get(ctx);
  if (!cache) { cache = new Map(); restored.set(ctx, cache); }
  const key = cookieName + ':' + site;
  if (cache.has(key)) return cache.get(key);
  const token = ctx.cookies[cookieName];
  const user = db.sessionUser(token, site);
  if (!user || !accepts(user)) {
    if (token) ctx.clearCookie({ name: cookieName, sameSite: site === 'admin' ? 'Strict' : 'Lax' });
    cache.set(key, null); return null;
  }
  db.touchSession(token, site);
  // Refresh database and browser expiries together, at most once per day. A closed
  // browser needs no background task; the next authenticated visit does the refresh.
  const renewed = db.renewSession(token, site);
  if (renewed) ctx.setCookie(token, cookieOptions(cookieName, site, renewed.expires));
  cache.set(key, user); return user;
}

function signOut(ctx, cookieName, site) {
  db.destroySession(ctx.cookies[cookieName]);
  ctx.clearCookie({ name: cookieName, sameSite: site === 'admin' ? 'Strict' : 'Lax' });
}

function markReauth(ctx, cookieName, site, ttlMs = REAUTH_TTL_MS) {
  const token = ctx.cookies[cookieName];
  return db.markSessionReauth(token, site, ttlMs);
}

function getReauthStatus(ctx, cookieName, site) {
  const token = ctx.cookies[cookieName];
  return db.getSessionReauthStatus(token, site);
}

module.exports = {
  REAUTH_TTL_MS,
  signIn,
  restore,
  signOut,
  markReauth,
  getReauthStatus
};
