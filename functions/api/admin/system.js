// Cloudflare Pages Function: /api/admin/system (Protected by _middleware.js: superadmin only)
import { getPublicSignupStatus, setPublicSignupEnabled } from '../_signup-settings.js';

export async function onRequest(context) {
    const { request, env } = context;

    const json = (data, status = 200) => new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });

    if (!env.DB) {
        return json({ mock: true });
    }

    try {
        if (request.method === 'PUT' || request.method === 'POST') {
            const body = await request.json().catch(() => ({}));
            if (body.action === 'set_public_signup' || typeof body.enabled === 'boolean') {
                if (typeof body.enabled !== 'boolean') {
                    return json({ success: false, error: 'Giá trị trạng thái không hợp lệ.' }, 400);
                }
                const status = await setPublicSignupEnabled(env, body.enabled);
                return json({
                    success: true,
                    ...status,
                    message: status.lockedByEnv
                        ? 'Biến môi trường DISABLE_PUBLIC_SIGNUP đang khóa đăng ký ở mức hệ thống.'
                        : status.enabled
                            ? 'Đã mở tính năng đăng ký Dùng thử 14 ngày.'
                            : 'Đã khóa và ẩn tính năng đăng ký Dùng thử 14 ngày.'
                });
            }
            return json({ success: false, error: 'Thao tác không được hỗ trợ.' }, 400);
        }

        const signupStatus = await getPublicSignupStatus(env);
        const url = new URL(request.url);
        if (url.searchParams.get('action') === 'signup_status') {
            return json({ success: true, ...signupStatus });
        }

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
            public_signup_enabled: signupStatus.enabled,
            public_signup_locked_by_env: signupStatus.lockedByEnv,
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
