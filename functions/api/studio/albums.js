// Cloudflare Pages Function: /api/studio/albums (Protected + Tenant-Isolated)
import { jsonResponse } from '../_security.js';

async function resolveTenantStudioId(env, auth, requestedId, requestedSlug) {
    if (auth.role !== 'superadmin') {
        return Number(auth.studioId);
    }
    if (requestedId) return Number(requestedId);
    if (requestedSlug) {
        const s = await env.DB.prepare('SELECT id FROM studios WHERE slug = ?').bind(requestedSlug).first();
        if (s) return Number(s.id);
    }
    return null;
}

export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const auth = context.data?.auth;

    if (!auth) {
        return jsonResponse({ success: false, error: 'Yêu cầu đăng nhập.' }, 401);
    }
    if (!env.DB) {
        return jsonResponse({ success: false, error: 'Database chưa được kết nối.' }, 503);
    }

    try {
        if (request.method === 'GET') {
            const studioSlug = url.searchParams.get('studio_slug');
            const albumId = url.searchParams.get('album_id');
            const tenantId = await resolveTenantStudioId(env, auth, url.searchParams.get('studio_id'), studioSlug);

            if (albumId) {
                const sql = tenantId
                    ? `SELECT a.*, s.name as studio_name, s.slug as studio_slug, s.status as studio_status
                       FROM albums a JOIN studios s ON a.studio_id = s.id
                       WHERE a.id = ? AND a.studio_id = ?`
                    : `SELECT a.*, s.name as studio_name, s.slug as studio_slug, s.status as studio_status
                       FROM albums a JOIN studios s ON a.studio_id = s.id
                       WHERE a.id = ?`;
                const album = tenantId
                    ? await env.DB.prepare(sql).bind(albumId, tenantId).first()
                    : await env.DB.prepare(sql).bind(albumId).first();

                if (!album) {
                    return jsonResponse({ success: false, error: 'Không tìm thấy album hoặc không có quyền truy cập.' }, 404);
                }

                const photos = await env.DB.prepare(`
                    SELECT p.*,
                           (SELECT COUNT(*) FROM selections s WHERE s.photo_id = p.id AND s.is_favorite = 1) as selected_count,
                           (SELECT note FROM selections s WHERE s.photo_id = p.id LIMIT 1) as client_note
                    FROM photos p
                    WHERE p.album_id = ? AND p.studio_id = ?
                    ORDER BY p.sort_order ASC, p.id ASC
                `).bind(album.id, album.studio_id).all();

                return jsonResponse({ success: true, album, photos: photos.results });
            }

            let query = `
                SELECT a.*,
                       (SELECT COUNT(*) FROM photos WHERE album_id = a.id) as photo_count,
                       (SELECT COUNT(*) FROM selections WHERE album_id = a.id AND is_favorite = 1) as selected_count
                FROM albums a
                JOIN studios s ON a.studio_id = s.id
            `;
            const params = [];
            if (tenantId) {
                query += ' WHERE a.studio_id = ? ';
                params.push(tenantId);
            }
            query += ' ORDER BY a.created_at DESC ';

            const stmt = env.DB.prepare(query);
            const { results } = params.length ? await stmt.bind(...params).all() : await stmt.all();
            return jsonResponse({ success: true, albums: results });
        }

        if (request.method === 'POST') {
            const body = await request.json();
            const { studio_slug, studio_id, title, client_name, client_phone, shoot_date, pin_code, allow_download, description } = body;

            const finalStudioId = await resolveTenantStudioId(env, auth, studio_id, studio_slug);
            if (!finalStudioId || !title) {
                return jsonResponse({ success: false, error: 'Thiếu studio_id hoặc tiêu đề album' }, 400);
            }

            const slug = (title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-') + '-' + Date.now().toString(36)).replace(/^-+|-+$/g, '');

            const res = await env.DB.prepare(`
                INSERT INTO albums (studio_id, title, slug, client_name, client_phone, shoot_date, pin_code, allow_download, description, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
            `).bind(finalStudioId, title, slug, client_name || '', client_phone || '', shoot_date || '', pin_code || '', allow_download ?? 1, description || '').run();

            return jsonResponse({ success: true, id: res.meta.last_row_id, slug });
        }

        if (request.method === 'PUT') {
            const body = await request.json();
            const { id, title, client_name, client_phone, pin_code, allow_download, cover_photo_url, description } = body;
            if (!id) return jsonResponse({ success: false, error: 'Thiếu album id' }, 400);

            const tenantId = await resolveTenantStudioId(env, auth, body.studio_id, body.studio_slug);
            const sql = tenantId
                ? `UPDATE albums SET
                       title = COALESCE(?, title),
                       client_name = COALESCE(?, client_name),
                       client_phone = COALESCE(?, client_phone),
                       pin_code = COALESCE(?, pin_code),
                       allow_download = COALESCE(?, allow_download),
                       cover_photo_url = COALESCE(?, cover_photo_url),
                       description = COALESCE(?, description)
                   WHERE id = ? AND studio_id = ?`
                : `UPDATE albums SET
                       title = COALESCE(?, title),
                       client_name = COALESCE(?, client_name),
                       client_phone = COALESCE(?, client_phone),
                       pin_code = COALESCE(?, pin_code),
                       allow_download = COALESCE(?, allow_download),
                       cover_photo_url = COALESCE(?, cover_photo_url),
                       description = COALESCE(?, description)
                   WHERE id = ?`;

            const stmt = env.DB.prepare(sql);
            const result = tenantId
                ? await stmt.bind(title ?? null, client_name ?? null, client_phone ?? null, pin_code ?? null, allow_download ?? null, cover_photo_url ?? null, description ?? null, id, tenantId).run()
                : await stmt.bind(title ?? null, client_name ?? null, client_phone ?? null, pin_code ?? null, allow_download ?? null, cover_photo_url ?? null, description ?? null, id).run();

            if (!result.meta?.changes) {
                return jsonResponse({ success: false, error: 'Không tìm thấy album hoặc không có quyền chỉnh sửa.' }, 404);
            }
            return jsonResponse({ success: true, message: 'Cập nhật album thành công' });
        }

        if (request.method === 'DELETE') {
            const id = url.searchParams.get('id');
            if (!id) return jsonResponse({ success: false, error: 'Thiếu album id' }, 400);

            const tenantId = await resolveTenantStudioId(env, auth, url.searchParams.get('studio_id'), url.searchParams.get('studio_slug'));
            const result = tenantId
                ? await env.DB.prepare('DELETE FROM albums WHERE id = ? AND studio_id = ?').bind(id, tenantId).run()
                : await env.DB.prepare('DELETE FROM albums WHERE id = ?').bind(id).run();

            if (!result.meta?.changes) {
                return jsonResponse({ success: false, error: 'Không tìm thấy album hoặc không có quyền xóa.' }, 404);
            }
            return jsonResponse({ success: true, message: 'Đã xóa album' });
        }

        return jsonResponse({ error: 'Method Not Allowed' }, 405);
    } catch {
        return jsonResponse({ success: false, error: 'Lỗi xử lý yêu cầu album.' }, 500);
    }
}
