// Cloudflare Pages Function: /api/admin/plans
export async function onRequest(context) {
    const { request, env } = context;

    const json = (data, status = 200) => new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });

    if (!env.DB) {
        return json({ mock: true });
    }

    try {
        if (request.method === 'GET') {
            const { results } = await env.DB.prepare('SELECT * FROM plans ORDER BY price ASC').all();
            return json({ success: true, plans: results });
        }

        if (request.method === 'POST' || request.method === 'PUT') {
            const body = await request.json();
            const { id, name, price, storage_limit_mb, max_albums, features } = body;

            await env.DB.prepare(`
                INSERT INTO plans (id, name, price, storage_limit_mb, max_albums, features)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    price = excluded.price,
                    storage_limit_mb = excluded.storage_limit_mb,
                    max_albums = excluded.max_albums,
                    features = excluded.features
            `).bind(id, name, price, storage_limit_mb, max_albums, typeof features === 'string' ? features : JSON.stringify(features)).run();

            return json({ success: true, message: 'Đã lưu gói dịch vụ' });
        }

        return json({ error: 'Method Not Allowed' }, 405);
    } catch (err) {
        return json({ success: false, error: err.message }, 500);
    }
}
