// Cloudflare Pages Function: /api/client/album
// Public endpoint for clients to view and select photos, enforcing PIN protection when album.pin_code is set.
import {
    ALBUM_PIN_COOKIE_NAME,
    getJwtSecret,
    jsonResponse,
    parseCookies,
    signJwt,
    verifyJwt
} from '../_security.js';

async function isAlbumPinAuthorized(request, env, album) {
    const expectedPin = String(album?.pin_code || '').trim();
    if (!expectedPin) return true;

    const url = new URL(request.url);
    const providedPin = String(
        request.headers.get('X-Album-Pin') ||
        url.searchParams.get('pin') ||
        ''
    ).trim();
    if (providedPin && providedPin === expectedPin) {
        return true;
    }

    try {
        const cookies = parseCookies(request);
        const token = cookies[ALBUM_PIN_COOKIE_NAME] || '';
        if (token) {
            const claims = await verifyJwt(token, getJwtSecret(env));
            if (claims && Number(claims.albumId) === Number(album.id) && claims.scope === 'album_pin') {
                return true;
            }
        }
    } catch {}
    return false;
}

export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);

    if (!env.DB) {
        return jsonResponse({ success: false, error: 'Database chưa được kết nối.' }, 503);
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
                return jsonResponse({ success: false, error: 'Không tìm thấy album này.' }, 404);
            }

            if (album.studio_status === 'suspended') {
                return jsonResponse({
                    success: false,
                    suspended: true,
                    error: 'Studio hiện đang tạm ngưng hoạt động hoặc bảo trì. Vui lòng liên hệ trực tiếp với Studio!'
                }, 403);
            }

            const authorized = await isAlbumPinAuthorized(request, env, album);
            if (!authorized) {
                return jsonResponse({
                    success: true,
                    requires_pin: true,
                    album: {
                        id: album.id,
                        title: album.title,
                        slug: album.slug,
                        has_pin: true,
                        studio: {
                            name: album.studio_name,
                            slug: album.studio_slug,
                            logo: album.studio_logo
                        }
                    },
                    photos: []
                }, 401);
            }

            const photos = await env.DB.prepare(`
                SELECT p.id, p.filename, p.file_url, p.thumbnail_url, p.category, p.width, p.height,
                       s.is_favorite, s.note
                FROM photos p
                LEFT JOIN selections s ON s.photo_id = p.id AND s.album_id = p.album_id
                WHERE p.album_id = ?
                ORDER BY p.sort_order ASC, p.id ASC
            `).bind(album.id).all();

            return jsonResponse({
                success: true,
                requires_pin: false,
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
            const body = await request.json().catch(() => ({}));

            if (body.action === 'verify_pin') {
                const { album_id, pin } = body;
                if (!album_id || !pin) {
                    return jsonResponse({ success: false, error: 'Vui lòng nhập mã PIN.' }, 400);
                }
                const album = await env.DB.prepare('SELECT id, pin_code FROM albums WHERE id = ?').bind(album_id).first();
                if (!album) {
                    return jsonResponse({ success: false, error: 'Không tìm thấy album.' }, 404);
                }
                if (String(album.pin_code || '').trim() !== String(pin).trim()) {
                    return jsonResponse({ success: false, error: 'Mã PIN không chính xác.' }, 403);
                }
                const token = await signJwt({ albumId: album.id, scope: 'album_pin' }, getJwtSecret(env), 60 * 60 * 12);
                const cookie = `${ALBUM_PIN_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200`;
                return jsonResponse({ success: true, verified: true }, 200, { 'Set-Cookie': cookie });
            }

            const { album_id, selections, client_name, client_phone, is_final_submit, pin } = body;
            if (!album_id || !Array.isArray(selections)) {
                return jsonResponse({ success: false, error: 'Dữ liệu chọn ảnh không hợp lệ' }, 400);
            }

            const album = await env.DB.prepare('SELECT id, pin_code FROM albums WHERE id = ?').bind(album_id).first();
            if (!album) {
                return jsonResponse({ success: false, error: 'Không tìm thấy album.' }, 404);
            }

            let authorized = await isAlbumPinAuthorized(request, env, album);
            if (!authorized && pin && String(album.pin_code || '').trim() === String(pin).trim()) {
                authorized = true;
            }
            if (!authorized) {
                return jsonResponse({ success: false, error: 'Yêu cầu xác thực mã PIN album.' }, 403);
            }

            const statements = [
                env.DB.prepare('DELETE FROM selections WHERE album_id = ?').bind(album_id)
            ];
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
                    env.DB.prepare('UPDATE albums SET is_submitted = 1, submitted_at = CURRENT_TIMESTAMP WHERE id = ?')
                        .bind(album_id)
                );
            }
            await env.DB.batch(statements);

            return jsonResponse({
                success: true,
                message: is_final_submit ? 'Đã gửi danh sách chọn ảnh thành công tới Studio!' : 'Đã lưu lựa chọn tạm thời',
                saved_count: selections.filter(s => s.is_favorite).length
            });
        }

        return jsonResponse({ error: 'Method Not Allowed' }, 405);
    } catch {
        return jsonResponse({ success: false, error: 'Lỗi xử lý yêu cầu album.' }, 500);
    }
}
