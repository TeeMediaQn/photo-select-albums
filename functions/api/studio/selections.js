// Cloudflare Pages Function: /api/studio/selections (Protected + Tenant-Isolated)
import { jsonResponse } from '../_security.js';

export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const albumId = url.searchParams.get('album_id');
    const auth = context.data?.auth;

    if (!auth) return jsonResponse({ success: false, error: 'Yêu cầu đăng nhập.' }, 401);
    if (!env.DB) return jsonResponse({ success: false, error: 'Database chưa được kết nối.' }, 503);

    try {
        if (!albumId) return jsonResponse({ success: false, error: 'Thiếu album_id' }, 400);

        const tenantCheckSql = auth.role === 'superadmin'
            ? 'SELECT id, studio_id FROM albums WHERE id = ?'
            : 'SELECT id, studio_id FROM albums WHERE id = ? AND studio_id = ?';
        const album = auth.role === 'superadmin'
            ? await env.DB.prepare(tenantCheckSql).bind(albumId).first()
            : await env.DB.prepare(tenantCheckSql).bind(albumId, Number(auth.studioId)).first();

        if (!album) {
            return jsonResponse({ success: false, error: 'Không tìm thấy album hoặc không có quyền truy cập.' }, 404);
        }

        const selections = await env.DB.prepare(`
            SELECT s.*, p.filename, p.file_url, p.category, p.file_size_bytes
            FROM selections s
            JOIN photos p ON s.photo_id = p.id
            WHERE s.album_id = ? AND p.studio_id = ? AND s.is_favorite = 1
            ORDER BY s.created_at ASC
        `).bind(album.id, album.studio_id).all();

        const filenames = selections.results.map(s => s.filename);
        return jsonResponse({
            success: true,
            total_selected: selections.results.length,
            selections: selections.results,
            export: {
                filenames,
                lightroom_text: filenames.join('\n'),
                lightroom_comma: filenames.join(', ')
            }
        });
    } catch {
        return jsonResponse({ success: false, error: 'Lỗi tải danh sách ảnh đã chọn.' }, 500);
    }
}
