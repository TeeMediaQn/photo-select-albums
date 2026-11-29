// Cloudflare Pages Function: /api/admin/studios
export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);

    const json = (data, status = 200) => new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });

    if (!env.DB) {
        return json({
            mock: true,
            message: 'Cloudflare D1 is not bound. Client will use LocalStorage / Mock engine.'
        });
    }

    try {
        if (request.method === 'GET') {
            const { results } = await env.DB.prepare(`
                SELECT s.*, p.name as plan_name, p.storage_limit_mb as plan_storage_limit,
                       (SELECT COUNT(*) FROM albums WHERE studio_id = s.id) as album_count
                FROM studios s
                LEFT JOIN plans p ON s.plan_id = p.id
                ORDER BY s.created_at DESC
            `).all();
            return json({ success: true, studios: results });
        }

        if (request.method === 'POST') {
            const body = await request.json();
            const { slug, name, email, password, plan_id, phone } = body;

            if (!slug || !name || !email || !password) {
                return json({ success: false, error: 'Thiếu thông tin bắt buộc (slug, tên, email, mật khẩu)' }, 400);
            }

            // Check if plan exists to get storage limit
            const plan = await env.DB.prepare('SELECT storage_limit_mb FROM plans WHERE id = ?').bind(plan_id || 'free').first();
            const storageLimit = plan ? plan.storage_limit_mb : 2048;

            const res = await env.DB.prepare(`
                INSERT INTO studios (slug, name, email, password_hash, phone, plan_id, status, storage_limit_mb)
                VALUES (?, ?, ?, ?, ?, ?, 'active', ?)
            `).bind(slug.toLowerCase().trim(), name.trim(), email.trim(), password, phone || '', plan_id || 'free', storageLimit).run();

            return json({ success: true, id: res.meta.last_row_id });
        }

        if (request.method === 'PUT') {
            const body = await request.json();
            const { id, status, plan_id, name, phone } = body;

            if (!id) return json({ success: false, error: 'Thiếu Studio ID' }, 400);

            if (status !== undefined) {
                await env.DB.prepare('UPDATE studios SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
                    .bind(status, id).run();
            }

            if (plan_id !== undefined) {
                const plan = await env.DB.prepare('SELECT storage_limit_mb FROM plans WHERE id = ?').bind(plan_id).first();
                const storageLimit = plan ? plan.storage_limit_mb : 2048;
                await env.DB.prepare('UPDATE studios SET plan_id = ?, storage_limit_mb = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
                    .bind(plan_id, storageLimit, id).run();
            }

            return json({ success: true, message: 'Cập nhật studio thành công' });
        }

        if (request.method === 'DELETE') {
            const id = url.searchParams.get('id');
            if (!id) return json({ success: false, error: 'Thiếu ID studio' }, 400);

            await env.DB.prepare('DELETE FROM studios WHERE id = ?').bind(id).run();
            return json({ success: true, message: 'Đã xóa studio' });
        }

        return json({ error: 'Method Not Allowed' }, 405);
    } catch (err) {
        return json({ success: false, error: err.message }, 500);
    }
}
