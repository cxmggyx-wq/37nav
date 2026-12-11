// 37°NAV — Cloudflare Pages Function (/api/daily-wallpaper) + 边缘 Cache API
// 直连官方 Bing 每日一图接口并在 Cloudflare 全球边缘节点缓存 6 小时：
// - GET /api/daily-wallpaper            → 返回今日壁纸 JSON（含原始 URL 与同源代理 URL）
// - GET /api/daily-wallpaper?mode=image → 返回今日高清壁纸图片流（同源可被前端存入 IndexedDB 秒开）

const META_CACHE_SECONDS = 6 * 3600;   // 6 小时
const IMAGE_CACHE_SECONDS = 12 * 3600; // 12 小时
const BING_API = 'https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=zh-CN';

function jsonRes(data, status = 200, cacheSeconds = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheSeconds > 0
        ? `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds}`
        : 'no-store',
    },
  });
}

async function fetchBingMeta() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const res = await fetch(BING_API, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; 37NAV-DailyWP/1.0)' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const img = data?.images?.[0];
    if (!img?.url) return null;
    const fullUrl = img.url.startsWith('http') ? img.url : `https://www.bing.com${img.url}`;
    return {
      url: fullUrl,
      title: img.title || '',
      copyright: img.copyright || '',
      startdate: img.startdate || '',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequestGet({ request, waitUntil }) {
  const reqUrl = new URL(request.url);
  const isImage = reqUrl.searchParams.get('mode') === 'image';
  const cache = caches.default;

  const cacheKeyUrl = new URL(reqUrl.origin + reqUrl.pathname);
  if (isImage) cacheKeyUrl.searchParams.set('mode', 'image');
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  const cached = await cache.match(cacheKey);
  if (cached) {
    const headers = new Headers(cached.headers);
    headers.set('X-Edge-Cache', 'HIT');
    return new Response(cached.body, { status: cached.status, headers });
  }

  const meta = await fetchBingMeta();
  if (!meta) {
    return jsonRes({ ok: false, error: '获取 Bing 每日壁纸失败' }, 502);
  }

  if (!isImage) {
    const payload = {
      ok: true,
      url: meta.url,
      proxyUrl: `${reqUrl.origin}/api/daily-wallpaper?mode=image&d=${encodeURIComponent(meta.startdate || 'today')}`,
      title: meta.title,
      copyright: meta.copyright,
      startdate: meta.startdate,
    };
    const res = jsonRes(payload, 200, META_CACHE_SECONDS);
    if (typeof waitUntil === 'function') waitUntil(cache.put(cacheKey, res.clone()).catch(() => {}));
    else await cache.put(cacheKey, res.clone()).catch(() => {});
    return res;
  }

  // 图片流模式：边缘拉取并缓存 12 小时，供前端同源 fetch 存入 IndexedDB
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const imgRes = await fetch(meta.url, { signal: ctrl.signal });
    if (!imgRes.ok) return jsonRes({ ok: false, error: '拉取壁纸图片失败' }, 502);
    const buf = await imgRes.arrayBuffer();
    const ct = imgRes.headers.get('content-type') || 'image/jpeg';
    const response = new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': ct,
        'Cache-Control': `public, max-age=${IMAGE_CACHE_SECONDS}, s-maxage=${IMAGE_CACHE_SECONDS}`,
        'X-Edge-Cache': 'MISS',
      },
    });
    if (typeof waitUntil === 'function') waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
    else await cache.put(cacheKey, response.clone()).catch(() => {});
    return response;
  } catch {
    return jsonRes({ ok: false, error: '壁纸图片加载超时' }, 504);
  } finally {
    clearTimeout(timer);
  }
}