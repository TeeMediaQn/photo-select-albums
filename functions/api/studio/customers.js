// Cloudflare Pages Function: /api/studio/customers (Protected + Tenant-Isolated)
import { jsonResponse } from '../_security.js';

async function resolveTenantStudioId(env, auth, requestedId, requestedSlug) {
    if (auth.role !== 'superadmin') {
        return Number(auth.studioId);
    }
    if (requestedId) return Number(requestedId);
    if (requestedSlug) {
        const s = await env.DB.prepare('SELECT id FROM studios WHERE slug = ?').bind(requestedSlug).first();
        if (s) return Number(s.id);
    }
    return null;
}

export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const auth = context.data?.auth;

    if (!auth) return jsonResponse({ success: false, error: 'Yêu cầu đăng nhập.' }, 401);
    if (!env.DB) return jsonResponse({ success: false, error: 'Database chưa được kết nối.' }, 503);

    try {
        const studioId = await resolveTenantStudioId(
            env,
            auth,
            url.searchParams.get('studio_id'),
            url.searchParams.get('studio_slug')
        );

        if (request.method === 'GET') {
            let query = 'SELECT * FROM customers';
            const params = [];
            if (studioId) {
                query += ' WHERE studio_id = ?';
                params.push(studioId);
            }
            query += ' ORDER BY created_at DESC';

            const stmt = env.DB.prepare(query);
            const { results } = params.length ? await stmt.bind(...params).all() : await stmt.all();
            return jsonResponse({ success: true, customers: results });
        }

        if (request.method === 'POST') {
            const body = await request.json();
            const { name, phone, email, package_name, shoot_date, budget, status, notes } = body;
            const targetStudioId = studioId || (auth.role === 'superadmin' ? Number(body.studio_id || 1) : Number(auth.studioId));

            if (!name || !targetStudioId) {
                return jsonResponse({ success: false, error: 'Thiếu tên khách hàng hoặc studio_id' }, 400);
            }

            const res = await env.DB.prepare(`
                INSERT INTO customers (studio_id, name, phone, email, package_name, shoot_date, budget, status, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).bind(targetStudioId, name, phone || '', email || '', package_name || '', shoot_date || '', budget || 0, status || 'lead', notes || '').run();

            return jsonResponse({ success: true, id: res.meta.last_row_id });
        }

        if (request.method === 'PUT') {
            const body = await request.json();
            const { id, name, phone, email, package_name, shoot_date, budget, status, notes } = body;
            if (!id) return jsonResponse({ success: false, error: 'Thiếu customer id' }, 400);

            const sql = studioId
                ? `UPDATE customers SET
                       name = COALESCE(?, name),
                       phone = COALESCE(?, phone),
                       email = COALESCE(?, email),
                       package_name = COALESCE(?, package_name),
                       shoot_date = COALESCE(?, shoot_date),
                       budget = COALESCE(?, budget),
                       status = COALESCE(?, status),
                       notes = COALESCE(?, notes)
                   WHERE id = ? AND studio_id = ?`
                : `UPDATE customers SET
                       name = COALESCE(?, name),
                       phone = COALESCE(?, phone),
                       email = COALESCE(?, email),
                       package_name = COALESCE(?, package_name),
                       shoot_date = COALESCE(?, shoot_date),
                       budget = COALESCE(?, budget),
                       status = COALESCE(?, status),
                       notes = COALESCE(?, notes)
                   WHERE id = ?`;

            const stmt = env.DB.prepare(sql);
            const result = studioId
                ? await stmt.bind(name ?? null, phone ?? null, email ?? null, package_name ?? null, shoot_date ?? null, budget ?? null, status ?? null, notes ?? null, id, studioId).run()
                : await stmt.bind(name ?? null, phone ?? null, email ?? null, package_name ?? null, shoot_date ?? null, budget ?? null, status ?? null, notes ?? null, id).run();

            if (!result.meta?.changes) {
                return jsonResponse({ success: false, error: 'Không tìm thấy khách hàng hoặc không có quyền chỉnh sửa.' }, 404);
            }
            return jsonResponse({ success: true, message: 'Đã cập nhật khách hàng' });
        }

        if (request.method === 'DELETE') {
            const id = url.searchParams.get('id');
            if (!id) return jsonResponse({ success: false, error: 'Thiếu id' }, 400);

            const result = studioId
                ? await env.DB.prepare('DELETE FROM customers WHERE id = ? AND studio_id = ?').bind(id, studioId).run()
                : await env.DB.prepare('DELETE FROM customers WHERE id = ?').bind(id).run();

            if (!result.meta?.changes) {
                return jsonResponse({ success: false, error: 'Không tìm thấy khách hàng hoặc không có quyền xóa.' }, 404);
            }
            return jsonResponse({ success: true, message: 'Đã xóa khách hàng' });
        }

        return jsonResponse({ error: 'Method Not Allowed' }, 405);
    } catch {
        return jsonResponse({ success: false, error: 'Lỗi xử lý danh sách khách hàng.' }, 500);
    }
}
