import { jsonResponse } from '../_security.js';

export async function onRequestGet({ request, env }) {
    const shareKey = new URL(request.url).searchParams.get('key') || '';
    if (!/^[a-f0-9]{32}$/.test(shareKey)) return jsonResponse({ success: false }, 400);
    if (!env.DB) return jsonResponse({ success: false }, 503);
    const album = await env.DB.prepare('SELECT allow_save FROM drive_albums WHERE share_key = ? AND deleted_at IS NULL')
        .bind(shareKey).first();
    return jsonResponse({ success: true, allow_save: Number(album?.allow_save) === 1 });
}
