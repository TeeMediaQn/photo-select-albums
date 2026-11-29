// Cloudflare Pages Function: /api/studio/customers
export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);

    const json = (data, status = 200) => new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });

    if (!env.DB) {
        return json({ mock: true });
    }

    try {
        const studioSlug = url.searchParams.get('studio_slug');
        let studioId = url.searchParams.get('studio_id');

        if (!studioId && studioSlug) {
            const s = await env.DB.prepare('SELECT id FROM studios WHERE slug = ?').bind(studioSlug).first();
            if (s) studioId = s.id;
        }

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
            return json({ success: true, customers: results });
        }

        if (request.method === 'POST') {
            const body = await request.json();
            const { name, phone, email, package_name, shoot_date, budget, status, notes } = body;

            if (!name) return json({ success: false, error: 'Thiếu tên khách hàng' }, 400);

            const res = await env.DB.prepare(`
                INSERT INTO customers (studio_id, name, phone, email, package_name, shoot_date, budget, status, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).bind(studioId || 1, name, phone || '', email || '', package_name || '', shoot_date || '', budget || 0, status || 'lead', notes || '').run();

            return json({ success: true, id: res.meta.last_row_id });
        }

        if (request.method === 'PUT') {
            const body = await request.json();
            const { id, name, phone, email, package_name, shoot_date, budget, status, notes } = body;

            if (!id) return json({ success: false, error: 'Thiếu customer id' }, 400);

            await env.DB.prepare(`
                UPDATE customers SET
                    name = COALESCE(?, name),
                    phone = COALESCE(?, phone),
                    email = COALESCE(?, email),
                    package_name = COALESCE(?, package_name),
                    shoot_date = COALESCE(?, shoot_date),
                    budget = COALESCE(?, budget),
                    status = COALESCE(?, status),
                    notes = COALESCE(?, notes)
                WHERE id = ?
            `).bind(name, phone, email, package_name, shoot_date, budget, status, notes, id).run();

            return json({ success: true, message: 'Đã cập nhật khách hàng' });
        }

        if (request.method === 'DELETE') {
            const id = url.searchParams.get('id');
            if (!id) return json({ success: false, error: 'Thiếu id' }, 400);

            await env.DB.prepare('DELETE FROM customers WHERE id = ?').bind(id).run();
            return json({ success: true, message: 'Đã xóa khách hàng' });
        }

        return json({ error: 'Method Not Allowed' }, 405);
    } catch (err) {
        return json({ success: false, error: err.message }, 500);
    }
}
