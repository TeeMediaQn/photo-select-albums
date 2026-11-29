// Cloudflare Pages Function: /api/client/album
// Public endpoint for clients to view and select photos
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
            const studioSlug = url.searchParams.get('studio');
            const albumSlug = url.searchParams.get('album');
            const albumId = url.searchParams.get('id');

            let album = null;
            if (albumId) {
                album = await env.DB.prepare(`
                    SELECT a.*, s.name as studio_name, s.slug as studio_slug, s.phone as studio_phone, s.status as studio_status, s.logo_url as studio_logo
                    FROM albums a
                    JOIN studios s ON a.studio_id = s.id
                    WHERE a.id = ?
                `).bind(albumId).first();
            } else if (studioSlug && albumSlug) {
                album = await env.DB.prepare(`
                    SELECT a.*, s.name as studio_name, s.slug as studio_slug, s.phone as studio_phone, s.status as studio_status, s.logo_url as studio_logo
                    FROM albums a
                    JOIN studios s ON a.studio_id = s.id
                    WHERE s.slug = ? AND (a.slug = ? OR a.id = ?)
                `).bind(studioSlug, albumSlug, albumSlug).first();
            }

            if (!album) {
                return json({ success: false, error: 'Không tìm thấy album này.' }, 404);
            }

            // Check if studio account is locked/suspended
            if (album.studio_status === 'suspended') {
                return json({
                    success: false,
                    suspended: true,
                    error: 'Studio hiện đang tạm ngưng hoạt động hoặc bảo trì. Vui lòng liên hệ trực tiếp với Studio!'
                }, 403);
            }

            // Fetch photos
            const photos = await env.DB.prepare(`
                SELECT p.id, p.filename, p.file_url, p.thumbnail_url, p.category, p.width, p.height,
                       s.is_favorite, s.note
                FROM photos p
                LEFT JOIN selections s ON s.photo_id = p.id AND s.album_id = p.album_id
                WHERE p.album_id = ?
                ORDER BY p.sort_order ASC, p.id ASC
            `).bind(album.id).all();

            return json({
                success: true,
                album: {
                    id: album.id,
                    title: album.title,
                    slug: album.slug,
                    client_name: album.client_name,
                    shoot_date: album.shoot_date,
                    cover_photo_url: album.cover_photo_url,
                    description: album.description,
                    allow_download: album.allow_download,
                    has_pin: Boolean(album.pin_code),
                    is_submitted: album.is_submitted,
                    studio: {
                        name: album.studio_name,
                        slug: album.studio_slug,
                        phone: album.studio_phone,
                        logo: album.studio_logo
                    }
                },
                photos: photos.results
            });
        }

        if (request.method === 'POST') {
            const body = await request.json();
            const { album_id, selections, client_name, client_phone, is_final_submit } = body;

            if (!album_id || !Array.isArray(selections)) {
                return json({ success: false, error: 'Dữ liệu chọn ảnh không hợp lệ' }, 400);
            }

            // Begin transaction / batch update
            const statements = [];

            // First delete existing selections for this album to sync cleanly
            statements.push(
                env.DB.prepare('DELETE FROM selections WHERE album_id = ?').bind(album_id)
            );

            for (const item of selections) {
                if (item.is_favorite || item.note) {
                    statements.push(
                        env.DB.prepare(`
                            INSERT INTO selections (album_id, photo_id, client_name, client_phone, is_favorite, note)
                            VALUES (?, ?, ?, ?, ?, ?)
                        `).bind(album_id, item.photo_id, client_name || '', client_phone || '', item.is_favorite ? 1 : 0, item.note || '')
                    );
                }
            }

            if (is_final_submit) {
                statements.push(
                    env.DB.prepare(`
                        UPDATE albums SET is_submitted = 1, submitted_at = CURRENT_TIMESTAMP WHERE id = ?
                    `).bind(album_id)
                );
            }

            await env.DB.batch(statements);

            return json({
                success: true,
                message: is_final_submit ? 'Đã gửi danh sách chọn ảnh thành công tới Studio!' : 'Đã lưu lựa chọn tạm thời',
                saved_count: selections.filter(s => s.is_favorite).length
            });
        }

        return json({ error: 'Method Not Allowed' }, 405);
    } catch (err) {
        return json({ success: false, error: err.message }, 500);
    }
}
