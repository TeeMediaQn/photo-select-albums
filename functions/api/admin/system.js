// Cloudflare Pages Function: /api/admin/system
export async function onRequest(context) {
    const { env } = context;

    const json = (data, status = 200) => new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });

    if (!env.DB) {
        return json({ mock: true });
    }

    try {
        const stats = await env.DB.prepare(`
            SELECT 
                COUNT(*) as total_studios,
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active_studios,
                SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) as suspended_studios,
                SUM(storage_used_bytes) as total_storage_used_bytes,
                SUM(storage_limit_mb) as total_storage_limit_mb
            FROM studios
        `).first();

        const topUsage = await env.DB.prepare(`
            SELECT id, name, slug, status, storage_used_bytes, storage_limit_mb
            FROM studios
            ORDER BY storage_used_bytes DESC
            LIMIT 10
        `).all();

        const totalAlbums = await env.DB.prepare('SELECT COUNT(*) as count FROM albums').first();
        const totalPhotos = await env.DB.prepare('SELECT COUNT(*) as count FROM photos').first();

        return json({
            success: true,
            stats: {
                ...stats,
                total_albums: totalAlbums?.count || 0,
                total_photos: totalPhotos?.count || 0,
                r2_status: env.PHOTOS_BUCKET ? 'connected' : 'emulated'
            },
            studios_usage: topUsage.results
        });
    } catch (err) {
        return json({ success: false, error: err.message }, 500);
    }
}
