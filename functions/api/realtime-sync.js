// 37°NAV — Cloudflare Pages Function (/api/realtime-sync)
// 将已认证用户的 WebSocket / HTTP 实时同步请求路由到专属 Durable Object（SQLite + WebSocket Hibernation）
// 依赖 Pages Service Binding：SYNC_DO → 37nav-sync-do
import { resolveSyncIdentity, sha256Hex } from '../_shared/auth.js';

function jsonRes(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function resolveIdentityWithQueryFallback(request, env) {
  const direct = await resolveSyncIdentity(request, env);
  if (direct) return direct;
  // WebSocket 握手无法自定义 Header，未登录邮箱时允许通过 ?key= 传递同步码
  const qKey = (new URL(request.url).searchParams.get('key') || '').trim();
  if (qKey.length >= 8 && qKey.length <= 128) {
    return { key: qKey, mode: 'synckey', email: '' };
  }
  return null;
}

export async function onRequest({ request, env }) {
  if (!env?.SYNC_DO) {
    return jsonRes({ ok: false, error: '尚未绑定实时同步服务（SYNC_DO）' }, 503);
  }

  const identity = await resolveIdentityWithQueryFallback(request, env);
  if (!identity) {
    return jsonRes({ ok: false, error: '请先登录邮箱，或配置 8 位以上个人同步码' }, 401);
  }

  const salt = (typeof env?.SYNC_SALT === 'string' && env.SYNC_SALT.trim()) || '37nav-do-sync-v1';
  const roomKey = await sha256Hex(`${salt}:${identity.key}`);

  const headers = new Headers(request.headers);
  headers.set('X-Room-Key', roomKey);
  headers.delete('Cookie');

  const forwardReq = new Request(request.url, {
    method: request.method,
    headers,
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
  });

  return env.SYNC_DO.fetch(forwardReq);
}