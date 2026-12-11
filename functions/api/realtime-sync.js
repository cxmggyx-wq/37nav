// 37°NAV — Cloudflare Pages Function (/api/realtime-sync)
// 单人零配置实时云同步入口：直连专属 Durable Object（SQLite + WebSocket Hibernation）
// 依赖 Pages Service Binding：SYNC_DO → 37nav-sync-do

const SINGLE_USER_ROOM = '37nav-owner-room-v1';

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

export async function onRequest({ request, env }) {
  if (!env?.SYNC_DO) {
    return jsonRes({ ok: false, error: '尚未绑定实时同步服务（SYNC_DO）' }, 503);
  }
  if (!isSameOriginAllowed(request)) {
    return jsonRes({ ok: false, error: 'Forbidden origin' }, 403);
  }

  const headers = new Headers(request.headers);
  headers.set('X-Room-Key', SINGLE_USER_ROOM);
  headers.delete('Cookie');

  const forwardReq = new Request(request.url, {
    method: request.method,
    headers,
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
  });

  return env.SYNC_DO.fetch(forwardReq);
}
