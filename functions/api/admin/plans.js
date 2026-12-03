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
            const { results } = await env.DB.prepare("SELECT id, name FROM plans WHERE id IN ('annual', 'trial') ORDER BY id").all();
            return json({ success: true, plans: results });
        }

        return json({ success: false, error: 'PicFlow chỉ cung cấp gói 1 năm và dùng thử 14 ngày.' }, 405);
    } catch (err) {
        return json({ success: false, error: err.message }, 500);
    }
}
