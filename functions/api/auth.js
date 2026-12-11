// 37°NAV — 邮箱 6 位验证码免密登录接口 (/api/auth)
// 使用 Cloudflare Email Service 原生绑定（Service Binding: MAILER → 37nav-mailer）
// 依赖 Cloudflare Pages 绑定：
// - KV 命名空间：NAV_SYNC_KV（存储短期验证码与频率限制）
// - Service Binding：MAILER（指向绑定了 send_email 的 37nav-mailer Worker）
// - 环境变量：MAIL_FROM（默认 noreply@ssqd.net）、AUTH_SECRET（至少 16 位）

import {
  normalizeEmail,
  sha256Hex,
  hasAuthSecret,
  createSessionToken,
  verifySessionCookie,
  buildSessionCookieHeader,
  buildClearCookieHeader,
} from '../_shared/auth.js';

const OTP_TTL_SECONDS = 600;       // 验证码 10 分钟有效
const SEND_COOLDOWN_SECONDS = 60;  // 同邮箱 60 秒发送间隔
const IP_WINDOW_SECONDS = 600;     // 同 IP 10 分钟滑动窗口
const IP_MAX_SENDS = 10;           // 同 IP 10 分钟最多发 10 次
const MAX_VERIFY_ATTEMPTS = 5;     // 最多输错 5 次

function jsonRes(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function generateSixDigitCode() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(buf[0] % 1000000).padStart(6, '0');
}

function buildOtpHtml(code) {
  return `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;max-width:460px;margin:24px auto;padding:28px 24px;border-radius:16px;background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,0.12);">
  <div style="font-size:18px;font-weight:700;letter-spacing:0.5px;margin-bottom:8px;">37°NAV 云同步登录验证</div>
  <p style="font-size:14px;color:#cbd5e1;line-height:1.6;margin:0 0 20px;">你正在登录 37°NAV 跨设备云同步，请在 10 分钟内输入以下 6 位验证码：</p>
  <div style="font-size:32px;font-weight:800;letter-spacing:10px;text-align:center;padding:16px 0;border-radius:12px;background:rgba(56,189,248,0.14);color:#38bdf8;border:1px solid rgba(56,189,248,0.35);margin-bottom:20px;">${code}</div>
  <p style="font-size:12px;color:#94a3b8;line-height:1.5;margin:0;">如果这不是你的操作，请忽略此邮件。切勿将验证码泄露给他人。</p>
</div>`;
}

export async function onRequestGet({ request, env }) {
  const session = await verifySessionCookie(request, env);
  return jsonRes({
    ok: true,
    loggedIn: Boolean(session),
    email: session?.email || '',
    mailConfigured: Boolean(env?.MAILER),
    mailProvider: env?.MAILER ? 'cloudflare' : 'none',
  });
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonRes({ ok: false, error: '请求格式无效' }, 400);
  }

  const action = String(body?.action || '').trim();

  if (action === 'logout') {
    return jsonRes({ ok: true }, 200, { 'Set-Cookie': buildClearCookieHeader(request) });
  }

  if (!env?.NAV_SYNC_KV) {
    return jsonRes({ ok: false, error: '服务端未绑定 NAV_SYNC_KV，无法使用邮箱验证' }, 503);
  }
  if (!hasAuthSecret(env)) {
    return jsonRes({ ok: false, error: '服务端未配置 AUTH_SECRET（至少 16 位），暂不可用' }, 503);
  }

  const email = normalizeEmail(body?.email);
  if (!email) {
    return jsonRes({ ok: false, error: '请输入有效的邮箱地址' }, 400);
  }

  const emailHash = await sha256Hex(`otp-email:${email}`);
  const otpKey = `otp:${emailHash}`;
  const rlKey = `otp_rl:${emailHash}`;

  if (action === 'send') {
    if (!env?.MAILER) {
      return jsonRes(
        {
          ok: false,
          error: '尚未配置发信服务：请在 Cloudflare Pages 绑定 Service Binding（MAILER）',
        },
        503
      );
    }

    const recent = await env.NAV_SYNC_KV.get(rlKey);
    if (recent) {
      return jsonRes({ ok: false, error: '发送过于频繁，请 60 秒后再试' }, 429);
    }

    const clientIp = (request.headers.get('CF-Connecting-IP') || '').trim();
    let ipRlKey = '';
    let ipCount = 0;
    if (clientIp) {
      const ipHash = await sha256Hex(`otp-ip:${clientIp}`);
      ipRlKey = `otp_ip_rl:${ipHash}`;
      ipCount = Number(await env.NAV_SYNC_KV.get(ipRlKey) || 0);
      if (ipCount >= IP_MAX_SENDS) {
        return jsonRes({ ok: false, error: '当前网络发送验证码过于频繁，请 10 分钟后再试' }, 429);
      }
    }

    const code = generateSixDigitCode();
    const codeHash = await sha256Hex(`otp-code:${email}:${code}`);
    const subject = `[37°NAV] 你的登录验证码：${code}`;
    const html = buildOtpHtml(code);
    const text = `你的 37°NAV 登录验证码是：${code}（10 分钟内有效）。如非本人操作请忽略。`;

    try {
      const fromEmail = (typeof env?.MAIL_FROM === 'string' && env.MAIL_FROM.trim()) || 'noreply@ssqd.net';
      const cfRes = await env.MAILER.fetch('https://mailer.internal/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: { email: fromEmail, name: '37°NAV' },
          to: email,
          subject,
          html,
          text,
        }),
      });
      const cfData = await cfRes.json().catch(() => ({}));
      if (!cfRes.ok || cfData?.ok === false) {
        const msg = String(cfData?.error || '');
        if (/verif|destination|not allowed|recipient/i.test(msg)) {
          return jsonRes(
            {
              ok: false,
              error: '该邮箱尚未在 Cloudflare 验证：请先到收件箱点击 Cloudflare 发送的验证确认邮件，完成后再点「发验证码」',
            },
            403
          );
        }
        return jsonRes({ ok: false, error: `Cloudflare 邮件发送失败：${msg || `HTTP ${cfRes.status}`}` }, 502);
      }

      const expiresAt = Date.now() + OTP_TTL_SECONDS * 1000;
      const writes = [
        env.NAV_SYNC_KV.put(otpKey, JSON.stringify({ codeHash, attempts: 0, expiresAt }), {
          expirationTtl: OTP_TTL_SECONDS,
        }),
        env.NAV_SYNC_KV.put(rlKey, '1', { expirationTtl: SEND_COOLDOWN_SECONDS }),
      ];
      if (ipRlKey) {
        writes.push(env.NAV_SYNC_KV.put(ipRlKey, String(ipCount + 1), { expirationTtl: IP_WINDOW_SECONDS }));
      }
      await Promise.all(writes);

      return jsonRes({ ok: true, cooldown: SEND_COOLDOWN_SECONDS });
    } catch (err) {
      console.error(JSON.stringify({ event: 'auth_send_error', message: err?.message || 'unknown' }));
      return jsonRes({ ok: false, error: '发送验证码请求异常，请稍后重试' }, 500);
    }
  }

  if (action === 'verify') {
    const code = String(body?.code || '').trim();
    if (!/^\d{6}$/.test(code)) {
      return jsonRes({ ok: false, error: '请输入 6 位数字验证码' }, 400);
    }

    const raw = await env.NAV_SYNC_KV.get(otpKey);
    if (!raw) {
      return jsonRes({ ok: false, error: '验证码不存在或已过期，请重新发送' }, 400);
    }

    let record;
    try {
      record = JSON.parse(raw);
    } catch {
      await env.NAV_SYNC_KV.delete(otpKey);
      return jsonRes({ ok: false, error: '验证码状态异常，请重新发送' }, 400);
    }

    if (typeof record.expiresAt === 'number' && Date.now() > record.expiresAt) {
      await env.NAV_SYNC_KV.delete(otpKey);
      return jsonRes({ ok: false, error: '验证码已过期，请重新发送' }, 400);
    }

    if ((record.attempts || 0) >= MAX_VERIFY_ATTEMPTS) {
      await env.NAV_SYNC_KV.delete(otpKey);
      return jsonRes({ ok: false, error: '验证码错误次数过多，请重新获取' }, 429);
    }

    const inputHash = await sha256Hex(`otp-code:${email}:${code}`);
    if (inputHash !== record.codeHash) {
      const nextAttempts = (record.attempts || 0) + 1;
      if (nextAttempts >= MAX_VERIFY_ATTEMPTS) {
        await env.NAV_SYNC_KV.delete(otpKey);
        return jsonRes({ ok: false, error: '验证码错误次数过多，请重新获取' }, 429);
      }
      const remainingTtl = typeof record.expiresAt === 'number'
        ? Math.max(60, Math.ceil((record.expiresAt - Date.now()) / 1000))
        : OTP_TTL_SECONDS;
      await env.NAV_SYNC_KV.put(
        otpKey,
        JSON.stringify({ codeHash: record.codeHash, attempts: nextAttempts, expiresAt: record.expiresAt }),
        { expirationTtl: remainingTtl }
      );
      return jsonRes({ ok: false, error: `验证码错误（还可尝试 ${MAX_VERIFY_ATTEMPTS - nextAttempts} 次）` }, 400);
    }

    await env.NAV_SYNC_KV.delete(otpKey);
    const token = await createSessionToken(email, env);
    return jsonRes(
      { ok: true, email },
      200,
      { 'Set-Cookie': buildSessionCookieHeader(token, request) }
    );
  }

  return jsonRes({ ok: false, error: '不支持的操作类型' }, 400);
}