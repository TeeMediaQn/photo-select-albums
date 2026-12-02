// Cloudflare Pages Function: /api/admin/studios (Protected by _middleware.js: superadmin only)
import { hashPassword, jsonResponse } from '../_security.js';

export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);

    if (!env.DB) {
        return jsonResponse({ success: false, error: 'Database chưa được kết nối.' }, 503);
    }

    try {
        if (request.method === 'GET') {
            const { results } = await env.DB.prepare(`
                SELECT s.id, s.slug, s.name, s.email, s.phone, s.address, s.plan_id, s.status,
                       s.storage_used_bytes, s.storage_limit_mb, s.logo_url, s.banner_url, s.custom_domain,
                       s.created_at, s.updated_at,
                       p.name as plan_name, p.storage_limit_mb as plan_storage_limit,
                       (SELECT COUNT(*) FROM drive_albums WHERE owner_key='studio:' || s.id AND deleted_at IS NULL) as album_count,
                       (SELECT COUNT(*) FROM workspace_records WHERE owner_key='studio:' || s.id AND kind='contracts') as contract_count,
                       (SELECT COUNT(*) FROM workspace_records WHERE owner_key='studio:' || s.id AND kind='customers') as customer_count
                FROM studios s
                LEFT JOIN plans p ON s.plan_id = p.id
                ORDER BY s.created_at DESC
            `).all();
            return jsonResponse({ success: true, studios: results });
        }

        if (request.method === 'POST') {
            const body = await request.json();
            const { slug, name, email, password, plan_id, phone } = body;

            if (!slug || !name || !email || !password || String(password).length < 6) {
                return jsonResponse({ success: false, error: 'Thiếu thông tin bắt buộc hoặc mật khẩu < 6 ký tự.' }, 400);
            }

            const plan = await env.DB.prepare('SELECT storage_limit_mb FROM plans WHERE id = ?').bind(plan_id || 'free').first();
            const storageLimit = plan ? plan.storage_limit_mb : 2048;
            const passwordHash = await hashPassword(password);

            const res = await env.DB.prepare(`
                INSERT INTO studios (slug, name, email, password_hash, phone, plan_id, status, storage_limit_mb)
                VALUES (?, ?, ?, ?, ?, ?, 'active', ?)
            `).bind(
                String(slug).toLowerCase().trim(),
                String(name).trim(),
                String(email).trim().toLowerCase(),
                passwordHash,
                String(phone || '').trim(),
                plan_id || 'free',
                storageLimit
            ).run();

            return jsonResponse({ success: true, id: res.meta.last_row_id });
        }

        if (request.method === 'PUT') {
            const body = await request.json();
            const { id, status, plan_id, name, phone } = body;

            if (!id) return jsonResponse({ success: false, error: 'Thiếu Studio ID' }, 400);

            if (status !== undefined) {
                const cleanStatus = status === 'suspended' ? 'suspended' : 'active';
                await env.DB.prepare('UPDATE studios SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
                    .bind(cleanStatus, id).run();
            }

            if (plan_id !== undefined) {
                const plan = await env.DB.prepare('SELECT storage_limit_mb FROM plans WHERE id = ?').bind(plan_id).first();
                const storageLimit = plan ? plan.storage_limit_mb : 2048;
                await env.DB.prepare('UPDATE studios SET plan_id = ?, storage_limit_mb = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
                    .bind(plan_id, storageLimit, id).run();
            }

            if (name !== undefined || phone !== undefined) {
                await env.DB.prepare('UPDATE studios SET name = COALESCE(?, name), phone = COALESCE(?, phone), updated_at = CURRENT_TIMESTAMP WHERE id = ?')
                    .bind(name ?? null, phone ?? null, id).run();
            }

            return jsonResponse({ success: true, message: 'Cập nhật studio thành công' });
        }

        if (request.method === 'DELETE') {
            const id = url.searchParams.get('id');
            if (!id) return jsonResponse({ success: false, error: 'Thiếu ID studio' }, 400);

            await env.DB.prepare('DELETE FROM studios WHERE id = ?').bind(id).run();
            return jsonResponse({ success: true, message: 'Đã xóa studio' });
        }

        return jsonResponse({ error: 'Method Not Allowed' }, 405);
    } catch {
        return jsonResponse({ success: false, error: 'Lỗi xử lý yêu cầu quản trị.' }, 500);
    }
}
