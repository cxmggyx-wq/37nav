// 37°NAV — Cloudflare Pages Function (/api/icon-proxy) + 边缘 Cache API
// 解决浏览器 CORS 限制与国内直连图标源不稳定问题：
// - mode=doc：代抓目标网页 HTML / Manifest（限 512KB，边缘缓存 24 小时）
// - mode=img：代抓目标站点高清图标（限 1MB，边缘缓存 7 天）

const MAX_DOC_BYTES = 512 * 1024;
const MAX_IMG_BYTES = 1024 * 1024;
const DOC_CACHE_SECONDS = 24 * 3600;       // 24 小时
const IMG_CACHE_SECONDS = 7 * 24 * 3600;   // 7 天
const UPSTREAM_TIMEOUT_MS = 4500;

const PRIVATE_HOST_RE = /^(localhost|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?fc|\[?fd|\[?fe80)/i;

function jsonErr(message, status = 400) {
  return new Response(JSON.stringify({ ok: false, error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function isSafePublicUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    if (!host || !host.includes('.')) return null;
    if (PRIVATE_HOST_RE.test(host) || host.endsWith('.local') || host.endsWith('.internal')) return null;
    return u;
  } catch {
    return null;
  }
}

function isAllowedCaller(request) {
  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'same-site' && secFetchSite !== 'none') {
    return false;
  }
  return true;
}

async function readStreamWithLimit(res, maxBytes) {
  const cl = Number(res.headers.get('content-length') || 0);
  if (cl > maxBytes) return null;
  const reader = res.body?.getReader?.();
  if (!reader) {
    const buf = await res.arrayBuffer();
    return buf.byteLength <= maxBytes ? buf : null;
  }
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* ignore */ }
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out.buffer;
}

export async function onRequestGet({ request, waitUntil }) {
  if (!isAllowedCaller(request)) {
    return jsonErr('仅允许同源站点调用边缘代理', 403);
  }

  const reqUrl = new URL(request.url);
  const mode = reqUrl.searchParams.get('mode') === 'doc' ? 'doc' : 'img';
  const target = isSafePublicUrl(reqUrl.searchParams.get('url'));
  if (!target) {
    return jsonErr('目标 URL 无效或不允许访问内网地址', 400);
  }

  // 1. 优先命中 Cloudflare 全球边缘 Cache API
  const cache = caches.default;
  const cacheKeyUrl = new URL(reqUrl.origin + reqUrl.pathname);
  cacheKeyUrl.searchParams.set('mode', mode);
  cacheKeyUrl.searchParams.set('url', target.href);
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  const cached = await cache.match(cacheKey);
  if (cached) {
    const hitHeaders = new Headers(cached.headers);
    hitHeaders.set('X-Edge-Cache', 'HIT');
    return new Response(cached.body, { status: cached.status, headers: hitHeaders });
  }

  // 2. 边缘回源抓取（带超时与体积上限）
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const upstream = await fetch(target.href, {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; 37NAV-IconBot/1.0; +https://nav.ssqd.net)',
        Accept: mode === 'img'
          ? 'image/avif,image/webp,image/png,image/svg+xml,image/x-icon,image/*;q=0.8,*/*;q=0.2'
          : 'text/html,application/manifest+json,application/json;q=0.9,*/*;q=0.5',
      },
    });

    if (!upstream.ok) {
      return jsonErr(`上游响应异常（HTTP ${upstream.status}）`, 502);
    }

    const ct = (upstream.headers.get('content-type') || '').toLowerCase();
    if (mode === 'img') {
      const looksLikeImg = ct.startsWith('image/') || ct.includes('icon') || /\.(ico|png|svg|webp|jpe?g|gif)(\?|$)/i.test(target.pathname);
      if (!looksLikeImg) {
        return jsonErr('目标资源不是有效的图片类型', 415);
      }
    }

    const maxBytes = mode === 'img' ? MAX_IMG_BYTES : MAX_DOC_BYTES;
    const buf = await readStreamWithLimit(upstream, maxBytes);
    if (!buf || buf.byteLength === 0) {
      return jsonErr('目标资源为空或超出体积上限', 413);
    }

    const ttl = mode === 'img' ? IMG_CACHE_SECONDS : DOC_CACHE_SECONDS;
    const contentType = mode === 'img'
      ? (ct.startsWith('image/') ? ct : 'image/x-icon')
      : (ct || 'text/html; charset=utf-8');

    const response = new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': `public, max-age=${ttl}, s-maxage=${ttl}`,
        'X-Content-Type-Options': 'nosniff',
        'X-Edge-Cache': 'MISS',
      },
    });

    if (typeof waitUntil === 'function') {
      waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
    } else {
      await cache.put(cacheKey, response.clone()).catch(() => {});
    }
    return response;
  } catch (err) {
    const isAbort = err?.name === 'AbortError';
    return jsonErr(isAbort ? '上游请求超时' : '边缘代理抓取失败', isAbort ? 504 : 502);
  } finally {
    clearTimeout(timer);
  }
}