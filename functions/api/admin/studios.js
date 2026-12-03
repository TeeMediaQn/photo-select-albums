// Cloudflare Pages Function: /api/admin/studios (Protected by _middleware.js: superadmin only)
import { hashPassword, jsonResponse } from '../_security.js';

const planTerms = new Map([['annual', '+1 year'], ['trial', '+14 days']]);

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
                       s.created_at, s.updated_at, s.plan_expires_at,
                       p.name as plan_name,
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
            const { slug, name, email, password, plan_id = 'annual', phone } = body;

            if (!slug || !name || !email || !password || String(password).length < 6) {
                return jsonResponse({ success: false, error: 'Thiếu thông tin bắt buộc hoặc mật khẩu < 6 ký tự.' }, 400);
            }

            const term = planTerms.get(plan_id);
            if (!term) return jsonResponse({ success: false, error: 'Gói dịch vụ không hợp lệ.' }, 400);
            const passwordHash = await hashPassword(password);

            const res = await env.DB.prepare(`
                INSERT INTO studios (slug, name, email, password_hash, phone, plan_id, status, plan_expires_at)
                VALUES (?, ?, ?, ?, ?, ?, 'active', unixepoch('now', ?))
            `).bind(
                String(slug).toLowerCase().trim(),
                String(name).trim(),
                String(email).trim().toLowerCase(),
                passwordHash,
                String(phone || '').trim(),
                plan_id,
                term
            ).run();

            return jsonResponse({ success: true, id: res.meta.last_row_id });
        }

        if (request.method === 'PUT') {
            const body = await request.json();
            const { id, status, plan_id, name, phone, renew = false } = body;

            if (!id) return jsonResponse({ success: false, error: 'Thiếu Studio ID' }, 400);

            const term = planTerms.get(plan_id);
            if ((plan_id !== undefined && !term) || (renew && plan_id !== 'annual')) {
                return jsonResponse({ success: false, error: 'Gói dịch vụ không hợp lệ.' }, 400);
            }
            const cleanStatus = status === undefined ? null : status === 'suspended' ? 'suspended' : 'active';
            const updated = await env.DB.prepare(`UPDATE studios SET
                status = COALESCE(?1, status), name = COALESCE(?2, name), phone = COALESCE(?3, phone),
                plan_expires_at = CASE
                    WHEN ?4 IS NULL THEN plan_expires_at
                    WHEN ?4 <> COALESCE(plan_id, '') THEN unixepoch('now', ?5)
                    WHEN ?6 = 1 AND COALESCE(plan_expires_at, 0) <= unixepoch('now') THEN unixepoch('now', ?5)
                    ELSE plan_expires_at END,
                plan_id = COALESCE(?4, plan_id), updated_at = CURRENT_TIMESTAMP WHERE id = ?7`)
                .bind(cleanStatus, name ?? null, phone ?? null, plan_id ?? null, term ?? null, renew === true ? 1 : 0, id).run();
            if (!updated.meta.changes) return jsonResponse({ success: false, error: 'Không tìm thấy Studio.' }, 404);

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
