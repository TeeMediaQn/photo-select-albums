// Cloudflare Pages Function: /api/studio/albums
export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);

    const json = (data, status = 200) => new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });

    if (!env.DB) {
        return json({ mock: true });
    }

    try {
        if (request.method === 'GET') {
            const studioSlug = url.searchParams.get('studio_slug');
            const albumId = url.searchParams.get('album_id');

            if (albumId) {
                const album = await env.DB.prepare(`
                    SELECT a.*, s.name as studio_name, s.slug as studio_slug, s.status as studio_status
                    FROM albums a
                    JOIN studios s ON a.studio_id = s.id
                    WHERE a.id = ?
                `).bind(albumId).first();

                if (!album) return json({ success: false, error: 'Không tìm thấy album' }, 404);

                const photos = await env.DB.prepare(`
                    SELECT p.*, 
                           (SELECT COUNT(*) FROM selections s WHERE s.photo_id = p.id AND s.is_favorite = 1) as selected_count,
                           (SELECT note FROM selections s WHERE s.photo_id = p.id LIMIT 1) as client_note
                    FROM photos p
                    WHERE p.album_id = ?
                    ORDER BY p.sort_order ASC, p.id ASC
                `).bind(albumId).all();

                return json({ success: true, album, photos: photos.results });
            }

            let query = `
                SELECT a.*, 
                       (SELECT COUNT(*) FROM photos WHERE album_id = a.id) as photo_count,
                       (SELECT COUNT(*) FROM selections WHERE album_id = a.id AND is_favorite = 1) as selected_count
                FROM albums a
                JOIN studios s ON a.studio_id = s.id
            `;
            const params = [];

            if (studioSlug) {
                query += ' WHERE s.slug = ? ';
                params.push(studioSlug);
            }
            query += ' ORDER BY a.created_at DESC ';

            const stmt = env.DB.prepare(query);
            const { results } = params.length ? await stmt.bind(...params).all() : await stmt.all();
            return json({ success: true, albums: results });
        }

        if (request.method === 'POST') {
            const body = await request.json();
            const { studio_slug, studio_id, title, client_name, client_phone, shoot_date, pin_code, allow_download, description } = body;

            let finalStudioId = studio_id;
            if (!finalStudioId && studio_slug) {
                const s = await env.DB.prepare('SELECT id FROM studios WHERE slug = ?').bind(studio_slug).first();
                if (s) finalStudioId = s.id;
            }

            if (!finalStudioId || !title) {
                return json({ success: false, error: 'Thiếu studio_id hoặc tiêu đề album' }, 400);
            }

            const slug = (title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-') + '-' + Date.now().toString(36)).replace(/^-+|-+$/g, '');

            const res = await env.DB.prepare(`
                INSERT INTO albums (studio_id, title, slug, client_name, client_phone, shoot_date, pin_code, allow_download, description, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
            `).bind(finalStudioId, title, slug, client_name || '', client_phone || '', shoot_date || '', pin_code || '', allow_download ?? 1, description || '').run();

            return json({ success: true, id: res.meta.last_row_id, slug });
        }

        if (request.method === 'PUT') {
            const body = await request.json();
            const { id, title, client_name, client_phone, pin_code, allow_download, cover_photo_url, description } = body;

            if (!id) return json({ success: false, error: 'Thiếu album id' }, 400);

            await env.DB.prepare(`
                UPDATE albums SET
                    title = COALESCE(?, title),
                    client_name = COALESCE(?, client_name),
                    client_phone = COALESCE(?, client_phone),
                    pin_code = COALESCE(?, pin_code),
                    allow_download = COALESCE(?, allow_download),
                    cover_photo_url = COALESCE(?, cover_photo_url),
                    description = COALESCE(?, description)
                WHERE id = ?
            `).bind(title, client_name, client_phone, pin_code, allow_download, cover_photo_url, description, id).run();

            return json({ success: true, message: 'Cập nhật album thành công' });
        }

        if (request.method === 'DELETE') {
            const id = url.searchParams.get('id');
            if (!id) return json({ success: false, error: 'Thiếu album id' }, 400);

            await env.DB.prepare('DELETE FROM albums WHERE id = ?').bind(id).run();
            return json({ success: true, message: 'Đã xóa album' });
        }

        return json({ error: 'Method Not Allowed' }, 405);
    } catch (err) {
        return json({ success: false, error: err.message }, 500);
    }
}
