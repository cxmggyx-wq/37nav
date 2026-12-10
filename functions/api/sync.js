// 37°NAV — Cloudflare Pages Function (/api/sync) + KV 跨设备私有云同步接口
// 需在 Cloudflare Pages → 设置 → 绑定 中添加 KV 命名空间，变量名设为：NAV_SYNC_KV
import { resolveSyncIdentity } from '../_shared/auth.js';

const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB 上限

function corsHeaders(env) {
  const origin = typeof env?.ALLOWED_ORIGIN === 'string' ? env.ALLOWED_ORIGIN.trim() : '';
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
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

async function deriveKvKey(rawSyncKey, env) {
  const salt = typeof env?.SYNC_SALT === 'string' && env.SYNC_SALT ? env.SYNC_SALT : '37nav-cf-kv-v1';
  const input = new TextEncoder().encode(`${salt}:${rawSyncKey}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `sync:${hex}`;
}

function checkKvBinding(env) {
  if (!env?.NAV_SYNC_KV) {
    return jsonRes(
      { ok: false, error: '尚未绑定 KV 命名空间：请在 Cloudflare Pages 设置中绑定变量名为 NAV_SYNC_KV 的 KV' },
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
      Allow: 'GET, PUT, OPTIONS',
      'Cache-Control': 'no-store',
      ...corsHeaders(env),
    },
  });
}

export async function onRequestGet({ request, env }) {
  const kvErr = checkKvBinding(env);
  if (kvErr) return kvErr;

  const identity = await resolveSyncIdentity(request, env);
  if (!identity) {
    return jsonRes({ ok: false, error: '请先登录邮箱，或填写 8 位以上的个人同步码' }, 401, env);
  }

  try {
    const kvKey = await deriveKvKey(identity.key, env);
    const raw = await env.NAV_SYNC_KV.get(kvKey);
    if (!raw) {
      return jsonRes({
        ok: false,
        error: identity.mode === 'email'
          ? '该邮箱账号下暂无云端备份，请先在原设备点击「上传到云端」'
          : '该同步码下暂无云端备份，请先在原设备点击「上传到云端」',
      }, 404, env);
    }
    const record = JSON.parse(raw);
    return jsonRes({
      ok: true,
      updatedAt: record.updatedAt || record.snapshot?._meta?.exportedAt || '',
      snapshot: record.snapshot || record,
    }, 200, env);
  } catch (err) {
    console.error(JSON.stringify({ event: 'sync_get_error', message: err?.message || 'unknown' }));
    return jsonRes({ ok: false, error: '读取云端备份失败，请稍后重试' }, 500, env);
  }
}

export async function onRequestPut({ request, env }) {
  const kvErr = checkKvBinding(env);
  if (kvErr) return kvErr;

  const identity = await resolveSyncIdentity(request, env);
  if (!identity) {
    return jsonRes({ ok: false, error: '请先登录邮箱，或填写 8 位以上的个人同步码' }, 401, env);
  }

  try {
    const rawText = await request.text();
    const byteLen = new TextEncoder().encode(rawText).byteLength;
    if (byteLen > MAX_BODY_BYTES) {
      return jsonRes({ ok: false, error: '备份体积超过 2MB 上限，请先清理多余数据' }, 413, env);
    }

    const snapshot = JSON.parse(rawText);
    if (!snapshot?._meta || (snapshot._meta.app !== '37°NAV' && snapshot._meta.app !== 'Acrylic')) {
      return jsonRes({ ok: false, error: '无效的 37°NAV 备份数据结构' }, 400, env);
    }

    const updatedAt = snapshot._meta.exportedAt || new Date().toISOString();
    const kvKey = await deriveKvKey(identity.key, env);
    await env.NAV_SYNC_KV.put(kvKey, JSON.stringify({ updatedAt, snapshot }));

    return jsonRes({ ok: true, updatedAt }, 200, env);
  } catch (err) {
    console.error(JSON.stringify({ event: 'sync_put_error', message: err?.message || 'unknown' }));
    return jsonRes({ ok: false, error: '上传云端备份失败，请检查数据格式或稍后重试' }, 500, env);
  }
}