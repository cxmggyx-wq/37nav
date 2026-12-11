// 37°NAV — Cloudflare Pages Function (/api/r2-sync) + R2 对象存储云同步接口
// 支持全量 JSON 配置同步（最大 10MB）与本地上传的图片/视频壁纸同步（最大 50MB）
// 需在 Cloudflare Pages 绑定 R2 存储桶，变量名：NAV_SYNC_R2
import { resolveSyncIdentity } from '../_shared/auth.js';

const MAX_JSON_BYTES = 10 * 1024 * 1024;  // 10 MB
const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB

function corsHeaders(env) {
  const origin = typeof env?.ALLOWED_ORIGIN === 'string' ? env.ALLOWED_ORIGIN.trim() : '';
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Key',
  };
}

function jsonRes(data, status = 200, env = null) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(env),
    },
  });
}

async function derivePrefix(rawSyncKey, env) {
  const salt = typeof env?.SYNC_SALT === 'string' && env.SYNC_SALT ? env.SYNC_SALT : '37nav-cf-r2-v1';
  const input = new TextEncoder().encode(`${salt}:${rawSyncKey}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `r2/${hex}`;
}

function checkR2Binding(env) {
  if (!env?.NAV_SYNC_R2) {
    return jsonRes(
      { ok: false, error: '尚未绑定 R2 存储桶：请在 Cloudflare Pages 设置中绑定变量名为 NAV_SYNC_R2 的 R2 存储桶' },
      503,
      env
    );
  }
  return null;
}

export async function onRequestOptions({ env }) {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: 'GET, PUT, DELETE, OPTIONS',
      'Cache-Control': 'no-store',
      ...corsHeaders(env),
    },
  });
}

export async function onRequestGet({ request, env }) {
  const r2Err = checkR2Binding(env);
  if (r2Err) return r2Err;

  const identity = await resolveSyncIdentity(request, env);
  if (!identity) return jsonRes({ ok: false, error: '请先登录邮箱，或填写 8 位以上的个人同步码' }, 401, env);

  const url = new URL(request.url);
  const type = url.searchParams.get('type') || 'json';
  const prefix = await derivePrefix(identity.key, env);

  try {
    if (type === 'media') {
      const obj = await env.NAV_SYNC_R2.get(`${prefix}/media`);
      if (!obj) return jsonRes({ ok: false, error: '云端未找到壁纸媒体文件' }, 404, env);
      const headers = new Headers(corsHeaders(env));
      headers.set('Content-Type', obj.httpMetadata?.contentType || 'application/octet-stream');
      headers.set('Cache-Control', 'no-store');
      if (Number.isFinite(obj.size)) headers.set('Content-Length', String(obj.size));
      return new Response(obj.body, { status: 200, headers });
    }

    const obj = await env.NAV_SYNC_R2.get(`${prefix}/snapshot.json`);
    if (!obj) {
      return jsonRes({
        ok: false,
        error: identity.mode === 'email'
          ? '该邮箱账号下暂无 R2 云端备份，请先在原设备点击「上传到云端」'
          : '该同步码下暂无 R2 云端备份，请先在原设备点击「上传到云端」',
      }, 404, env);
    }
    const record = JSON.parse(await obj.text());
    const mediaHead = await env.NAV_SYNC_R2.head(`${prefix}/media`);

    return jsonRes({
      ok: true,
      updatedAt: record.updatedAt || record.snapshot?._meta?.exportedAt || '',
      hasMedia: Boolean(mediaHead),
      mediaSize: mediaHead?.size || 0,
      mediaType: mediaHead?.httpMetadata?.contentType || '',
      snapshot: record.snapshot || record,
    }, 200, env);
  } catch (err) {
    console.error(JSON.stringify({ event: 'r2_sync_get_error', message: err?.message || 'unknown' }));
    return jsonRes({ ok: false, error: '读取 R2 云端备份失败，请稍后重试' }, 500, env);
  }
}

export async function onRequestPut({ request, env }) {
  const r2Err = checkR2Binding(env);
  if (r2Err) return r2Err;

  const identity = await resolveSyncIdentity(request, env);
  if (!identity) return jsonRes({ ok: false, error: '请先登录邮箱，或填写 8 位以上的个人同步码' }, 401, env);

  const url = new URL(request.url);
  const type = url.searchParams.get('type') || 'json';
  const prefix = await derivePrefix(identity.key, env);

  try {
    if (type === 'media') {
      const ct = (request.headers.get('Content-Type') || '').toLowerCase();
      if (!ct.startsWith('image/') && !ct.startsWith('video/')) {
        return jsonRes({ ok: false, error: '仅支持上传图片或视频格式的壁纸媒体' }, 415, env);
      }
      const cl = Number(request.headers.get('Content-Length') || 0);
      if (cl > MAX_MEDIA_BYTES) {
        return jsonRes({ ok: false, error: '壁纸媒体体积超过 50MB 上限' }, 413, env);
      }
      const buf = await request.arrayBuffer();
      if (buf.byteLength > MAX_MEDIA_BYTES) {
        return jsonRes({ ok: false, error: '壁纸媒体体积超过 50MB 上限' }, 413, env);
      }
      await env.NAV_SYNC_R2.put(`${prefix}/media`, buf, {
        httpMetadata: { contentType: ct },
      });
      return jsonRes({ ok: true, mediaSize: buf.byteLength, mediaType: ct }, 200, env);
    }

    const rawText = await request.text();
    const byteLen = new TextEncoder().encode(rawText).byteLength;
    if (byteLen > MAX_JSON_BYTES) {
      return jsonRes({ ok: false, error: '备份 JSON 超过 10MB 上限' }, 413, env);
    }

    let snapshot;
    try {
      snapshot = JSON.parse(rawText);
    } catch {
      return jsonRes({ ok: false, error: '请求体不是有效的 JSON 格式' }, 400, env);
    }
    if (!snapshot?._meta || (snapshot._meta.app !== '37°NAV' && snapshot._meta.app !== 'Acrylic')) {
      return jsonRes({ ok: false, error: '无效的 37°NAV 备份数据结构' }, 400, env);
    }

    const updatedAt = snapshot._meta.exportedAt || new Date().toISOString();
    await env.NAV_SYNC_R2.put(
      `${prefix}/snapshot.json`,
      JSON.stringify({ updatedAt, snapshot }),
      { httpMetadata: { contentType: 'application/json; charset=utf-8' } }
    );
    return jsonRes({ ok: true, updatedAt }, 200, env);
  } catch (err) {
    console.error(JSON.stringify({ event: 'r2_sync_put_error', message: err?.message || 'unknown' }));
    return jsonRes({ ok: false, error: '上传 R2 云端备份失败，请稍后重试' }, 500, env);
  }
}

export async function onRequestDelete({ request, env }) {
  const r2Err = checkR2Binding(env);
  if (r2Err) return r2Err;

  const identity = await resolveSyncIdentity(request, env);
  if (!identity) return jsonRes({ ok: false, error: '请先登录邮箱，或填写个人同步码' }, 401, env);

  const url = new URL(request.url);
  if (url.searchParams.get('type') !== 'media') {
    return jsonRes({ ok: false, error: '不支持的删除类型' }, 400, env);
  }

  try {
    const prefix = await derivePrefix(identity.key, env);
    await env.NAV_SYNC_R2.delete(`${prefix}/media`);
    return jsonRes({ ok: true }, 200, env);
  } catch {
    return jsonRes({ ok: false, error: '清理云端壁纸媒体失败' }, 500, env);
  }
}