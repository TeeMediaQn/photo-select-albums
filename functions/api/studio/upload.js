// Cloudflare Pages Function: /api/studio/upload (Protected + Tenant-Isolated + Random UUID Keys)
import { jsonResponse } from '../_security.js';

export async function onRequest(context) {
    const { request, env } = context;
    const auth = context.data?.auth;

    if (!auth) return jsonResponse({ success: false, error: 'Yêu cầu đăng nhập.' }, 401);
    if (request.method !== 'POST') {
        return jsonResponse({ error: 'Method Not Allowed' }, 405);
    }

    try {
        const formData = await request.formData();
        const studioId = auth.role === 'superadmin'
            ? Number(formData.get('studio_id') || 1)
            : Number(auth.studioId);
        const albumId = formData.get('album_id');
        const category = String(formData.get('category') || 'Tất cả').slice(0, 60);
        const file = formData.get('file');

        if (!albumId || !file || typeof file === 'string') {
            return jsonResponse({ success: false, error: 'Thiếu album_id hoặc file ảnh' }, 400);
        }

        if (env.DB) {
            const album = await env.DB.prepare('SELECT id FROM albums WHERE id = ? AND studio_id = ?')
                .bind(albumId, studioId)
                .first();
            if (!album) {
                return jsonResponse({ success: false, error: 'Album không tồn tại hoặc không thuộc quyền Studio của bạn.' }, 403);
            }
        }

        const fileName = String(file.name || `photo-${Date.now()}.jpg`).slice(0, 120);
        const fileSize = Number(file.size || 0);
        const randomId = crypto.randomUUID();
        const key = `studio_${studioId}/album_${albumId}/${randomId}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

        let fileUrl = '';
        if (env.PHOTOS_BUCKET) {
            await env.PHOTOS_BUCKET.put(key, file.stream(), {
                httpMetadata: { contentType: file.type || 'image/jpeg' },
                customMetadata: { studioId: String(studioId), albumId: String(albumId), originalName: fileName }
            });
            const r2Domain = env.R2_PUBLIC_DOMAIN || 'https://photos.picflow.pages.dev';
            fileUrl = `${r2Domain}/${key}`;
        } else {
            return jsonResponse({ success: false, error: 'Storage bucket chưa được cấu hình.' }, 503);
        }

        if (env.DB) {
            const res = await env.DB.prepare(`
                INSERT INTO photos (studio_id, album_id, filename, file_url, thumbnail_url, file_size_bytes, category)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).bind(studioId, albumId, fileName, fileUrl, fileUrl, fileSize, category).run();

            await env.DB.prepare(`
                UPDATE studios SET storage_used_bytes = storage_used_bytes + ? WHERE id = ?
            `).bind(fileSize, studioId).run();

            return jsonResponse({
                success: true,
                photo: {
                    id: res.meta.last_row_id,
                    filename: fileName,
                    file_url: fileUrl,
                    file_size_bytes: fileSize,
                    category
                }
            });
        }

        return jsonResponse({ success: false, error: 'Database chưa được kết nối.' }, 503);
    } catch {
        return jsonResponse({ success: false, error: 'Lỗi tải ảnh lên.' }, 500);
    }
}
