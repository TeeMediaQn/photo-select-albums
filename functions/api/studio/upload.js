// Cloudflare Pages Function: /api/studio/upload
// Direct photo upload to Cloudflare R2 + D1 Metadata sync
export async function onRequest(context) {
    const { request, env } = context;

    const json = (data, status = 200) => new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });

    if (request.method !== 'POST') {
        return json({ error: 'Method Not Allowed' }, 405);
    }

    try {
        const formData = await request.formData();
        const studioId = formData.get('studio_id') || 1;
        const albumId = formData.get('album_id');
        const category = formData.get('category') || 'Tất cả';
        const file = formData.get('file');

        if (!albumId || !file) {
            return json({ success: false, error: 'Thiếu album_id hoặc file ảnh' }, 400);
        }

        const fileName = file.name || `photo-${Date.now()}.jpg`;
        const fileSize = file.size || 0;
        const key = `studio_${studioId}/album_${albumId}/${Date.now()}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

        let fileUrl = '';

        // If Cloudflare R2 bucket is bound
        if (env.PHOTOS_BUCKET) {
            await env.PHOTOS_BUCKET.put(key, file.stream(), {
                httpMetadata: { contentType: file.type || 'image/jpeg' },
                customMetadata: { studioId: String(studioId), albumId: String(albumId), originalName: fileName }
            });
            // Public R2 domain or worker route
            const r2Domain = env.R2_PUBLIC_DOMAIN || `https://photos.picflow.pages.dev`;
            fileUrl = `${r2Domain}/${key}`;
        } else {
            // Emulated/fallback URL (data url or placeholder)
            fileUrl = `https://images.unsplash.com/photo-1519741497674-611481863552?w=1600&auto=format&fit=crop&q=80&sig=${Date.now()}`;
        }

        if (env.DB) {
            const res = await env.DB.prepare(`
                INSERT INTO photos (studio_id, album_id, filename, file_url, thumbnail_url, file_size_bytes, category)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).bind(studioId, albumId, fileName, fileUrl, fileUrl, fileSize, category).run();

            // Update studio storage used
            await env.DB.prepare(`
                UPDATE studios SET storage_used_bytes = storage_used_bytes + ? WHERE id = ?
            `).bind(fileSize, studioId).run();

            return json({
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

        return json({
            success: true,
            photo: {
                id: Date.now(),
                filename: fileName,
                file_url: fileUrl,
                file_size_bytes: fileSize,
                category
            }
        });
    } catch (err) {
        return json({ success: false, error: err.message }, 500);
    }
}
