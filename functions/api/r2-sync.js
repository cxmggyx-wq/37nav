// 37°NAV — Cloudflare Pages Function (/api/r2-sync)
// 单人零配置 R2 对象存储接口：同步本地上传的图片/视频壁纸（最大 50MB）
// 依赖 Pages R2 Binding：NAV_SYNC_R2

const SINGLE_USER_PREFIX = 'r2/owner';
const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB

function jsonRes(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function isSameOriginAllowed(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  try {
    return origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function checkReady(request, env) {
  if (!env?.NAV_SYNC_R2) {
    return jsonRes({ ok: false, error: '尚未绑定 R2 存储桶（NAV_SYNC_R2）' }, 503);
  }
  if (!isSameOriginAllowed(request)) {
    return jsonRes({ ok: false, error: 'Forbidden origin' }, 403);
  }
  return null;
}

export async function onRequestGet({ request, env }) {
  const err = checkReady(request, env);
  if (err) return err;

  try {
    const obj = await env.NAV_SYNC_R2.get(`${SINGLE_USER_PREFIX}/media`);
    if (!obj) return jsonRes({ ok: false, error: '云端未找到壁纸媒体文件' }, 404);
    const headers = new Headers();
    headers.set('Content-Type', obj.httpMetadata?.contentType || 'application/octet-stream');
    headers.set('Cache-Control', 'no-store');
    if (Number.isFinite(obj.size)) headers.set('Content-Length', String(obj.size));
    return new Response(obj.body, { status: 200, headers });
  } catch (e) {
    console.error(JSON.stringify({ event: 'r2_sync_get_error', message: e?.message || 'unknown' }));
    return jsonRes({ ok: false, error: '读取壁纸媒体失败' }, 500);
  }
}

export async function onRequestPut({ request, env }) {
  const err = checkReady(request, env);
  if (err) return err;

  try {
    const ct = (request.headers.get('Content-Type') || '').toLowerCase();
    if (!ct.startsWith('image/') && !ct.startsWith('video/')) {
      return jsonRes({ ok: false, error: '仅支持上传图片或视频格式的壁纸媒体' }, 415);
    }
    const cl = Number(request.headers.get('Content-Length') || 0);
    if (cl > MAX_MEDIA_BYTES) {
      return jsonRes({ ok: false, error: '壁纸媒体体积超过 50MB 上限' }, 413);
    }
    const buf = await request.arrayBuffer();
    if (buf.byteLength > MAX_MEDIA_BYTES) {
      return jsonRes({ ok: false, error: '壁纸媒体体积超过 50MB 上限' }, 413);
    }
    await env.NAV_SYNC_R2.put(`${SINGLE_USER_PREFIX}/media`, buf, {
      httpMetadata: { contentType: ct },
    });
    return jsonRes({ ok: true, mediaSize: buf.byteLength, mediaType: ct }, 200);
  } catch (e) {
    console.error(JSON.stringify({ event: 'r2_sync_put_error', message: e?.message || 'unknown' }));
    return jsonRes({ ok: false, error: '上传壁纸媒体失败' }, 500);
  }
}

export async function onRequestDelete({ request, env }) {
  const err = checkReady(request, env);
  if (err) return err;

  try {
    await env.NAV_SYNC_R2.delete(`${SINGLE_USER_PREFIX}/media`);
    return jsonRes({ ok: true }, 200);
  } catch {
    return jsonRes({ ok: false, error: '清理云端壁纸媒体失败' }, 500);
  }
}
