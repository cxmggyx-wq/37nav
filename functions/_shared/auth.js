// 37°NAV — Cloudflare Pages Functions 共享身份认证工具（邮箱免密登录 Session Cookie）

const SESSION_COOKIE_NAME = 'nav_session';
const SESSION_TTL_SECONDS = 30 * 24 * 3600; // 30 天免登录

const enc = new TextEncoder();

export function normalizeEmail(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.length < 5 || s.length > 160) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return '';
  return s;
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(text)));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toBase64Url(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function hasAuthSecret(env) {
  const secret = (typeof env?.AUTH_SECRET === 'string' && env.AUTH_SECRET.trim())
    || (typeof env?.SYNC_SALT === 'string' && env.SYNC_SALT.trim());
  return Boolean(secret && secret.length >= 16);
}

async function getHmacKey(env) {
  const secret = (typeof env?.AUTH_SECRET === 'string' && env.AUTH_SECRET.trim())
    || (typeof env?.SYNC_SALT === 'string' && env.SYNC_SALT.trim());
  if (!secret || secret.length < 16) {
    throw new Error('AUTH_SECRET is not configured');
  }
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function createSessionToken(email, env) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    email,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const payloadB64 = toBase64Url(enc.encode(JSON.stringify(payload)));
  const key = await getHmacKey(env);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payloadB64));
  return `${payloadB64}.${toBase64Url(sig)}`;
}

function readCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  if (!header) return '';
  const pairs = header.split(';');
  for (const part of pairs) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return '';
}

export async function verifySessionCookie(request, env) {
  try {
    if (!hasAuthSecret(env)) return null;
    const token = readCookie(request, SESSION_COOKIE_NAME);
    if (!token) return null;
    const dot = token.indexOf('.');
    if (dot <= 0) return null;
    const payloadB64 = token.slice(0, dot);
    const sigB64 = token.slice(dot + 1);
    const key = await getHmacKey(env);
    const sigBytes = fromBase64Url(sigB64);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(payloadB64));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64)));
    const now = Math.floor(Date.now() / 1000);
    if (!payload?.email || typeof payload.exp !== 'number' || payload.exp <= now) return null;
    const email = normalizeEmail(payload.email);
    if (!email) return null;
    return { email, exp: payload.exp };
  } catch {
    return null;
  }
}

export function buildSessionCookieHeader(token, request, maxAge = SESSION_TTL_SECONDS) {
  const isHttps = new URL(request.url).protocol === 'https:';
  const securePart = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${securePart}`;
}

export function buildClearCookieHeader(request) {
  const isHttps = new URL(request.url).protocol === 'https:';
  const securePart = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${securePart}`;
}

/**
 * 统一解析云同步身份标识：
 * 1) 优先使用已登录的邮箱 Session Cookie（返回 `email:<normalizedEmail>`）
 * 2) 未登录时回退到请求头 `X-Sync-Key`（兼容传统同步码模式）
 */
export async function resolveSyncIdentity(request, env) {
  const session = await verifySessionCookie(request, env);
  if (session?.email) {
    return { key: `email:${session.email}`, mode: 'email', email: session.email };
  }
  const raw = (request.headers.get('X-Sync-Key') || '').trim();
  if (raw.length >= 8 && raw.length <= 128) {
    return { key: raw, mode: 'synckey', email: '' };
  }
  return null;
}