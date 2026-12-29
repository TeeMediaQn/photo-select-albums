import { jsonResponse } from '../_security.js';

export async function loadOwnerStudioBrand(db, ownerKey) {
    const [kind, rawId] = String(ownerKey || '').split(':');
    const id = Number(rawId || 0);
    if (kind === 'studio' && id > 0) {
        const row = await db.prepare('SELECT name, slug, phone, logo_url FROM studios WHERE id = ?').bind(id).first();
        if (row) {
            return {
                name: String(row.name || '').trim(),
                slug: String(row.slug || '').trim(),
                phone: String(row.phone || '').trim(),
                logo: String(row.logo_url || '').trim()
            };
        }
    }
    if (kind === 'admin' && id > 0) {
        const row = await db.prepare('SELECT name, phone, logo_url FROM admin_users WHERE id = ?').bind(id).first();
        if (row) {
            return {
                name: String(row.name || '').trim(),
                slug: 'admin',
                phone: String(row.phone || '').trim(),
                logo: String(row.logo_url || '').trim()
            };
        }
    }
    return null;
}

export async function onRequestGet({ request, env }) {
    const shareKey = new URL(request.url).searchParams.get('key') || '';
    if (!/^[a-f0-9]{32}$/.test(shareKey)) return jsonResponse({ success: false }, 400);
    if (!env.DB) return jsonResponse({ success: false }, 503);
    const album = await env.DB.prepare('SELECT owner_key, album_name, allow_save FROM drive_albums WHERE share_key = ? AND deleted_at IS NULL')
        .bind(shareKey).first();
    if (!album) {
        return jsonResponse({ success: true, allow_save: false, studio: null });
    }
    const studio = await loadOwnerStudioBrand(env.DB, album.owner_key).catch(() => null);
    return jsonResponse({
        success: true,
        allow_save: Number(album.allow_save) === 1,
        album_name: String(album.album_name || '').trim(),
        studio
    });
}
