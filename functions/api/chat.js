import { extractSessionToken, verifyAccountSession, parseCookies, jsonResponse } from './_security.js';

const cookieName = 'picflow_chat_guest';
const sendActions = new Set(['contact_admin', 'send_chat_message']);

export async function onRequestPost({ request, env }) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return jsonResponse({ success: false }, 403);
    const payload = await request.json().catch(() => null);
    if (!payload || (!sendActions.has(payload.action) && !['load_chat','set_chat_typing'].includes(payload.action))) {
        return jsonResponse({ success: false, message: 'Dữ liệu không hợp lệ.' }, 400);
    }

    const token = extractSessionToken(request);
    const auth = token ? await verifyAccountSession(token, env) : null;
    if (token && !auth) return jsonResponse({ success: false, message: 'Vui lòng đăng nhập lại.' }, 401);
    const guestId = parseCookies(request)[cookieName];
    const hasGuest = /^[0-9a-f-]{36}$/.test(guestId || '');
    const guest = hasGuest ? guestId : crypto.randomUUID();
    const conversation = auth ? 'account:' + auth.sub : 'guest:' + guest;
    const headers = !auth && !hasGuest
        ? { 'Set-Cookie': cookieName + '=' + guest + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000' }
        : {};
    const studio = String(payload.studio_slug || '').slice(0, 80);

    if (payload.action === 'set_chat_typing') return jsonResponse({ success: true }, 200, headers);
    if (sendActions.has(payload.action)) {
        const message = String(payload.message || '').trim();
        if (!message || message.length > 4000) return jsonResponse({ success: false, message: 'Tin nhắn phải có từ 1 đến 4.000 ký tự.' }, 400);
        await env.DB.prepare('INSERT INTO workspace_chat(conversation_key,studio_slug,message) VALUES(?,?,?)')
            .bind(conversation, studio, message).run();
    }
    const { results } = await env.DB.prepare('SELECT id,sender_type,message,created_at FROM workspace_chat WHERE conversation_key=? ORDER BY id DESC LIMIT 100')
        .bind(conversation).all();
    return jsonResponse({ success: true, data: results.reverse(), message: sendActions.has(payload.action) ? 'Đã lưu tin nhắn.' : undefined }, 200, headers);
}
