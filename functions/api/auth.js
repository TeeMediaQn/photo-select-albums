// Cloudflare Pages Function: /api/auth
export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const action = url.searchParams.get('action') || 'me';

    const json = (data, status = 200) => new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });

    if (request.method === 'POST' && action === 'login') {
        try {
            const body = await request.json();
            const { email, password } = body;

            // Check Super Admin
            if (email === (env.SUPERADMIN_EMAIL || 'admin@picflow.dev') && password === 'admin123') {
                return json({
                    success: true,
                    role: 'superadmin',
                    user: {
                        id: 0,
                        name: 'Picflow Super Admin',
                        email: email,
                        role: 'superadmin'
                    },
                    token: 'token_superadmin_' + Date.now()
                });
            }

            // Check Studio User if DB bound
            if (env.DB) {
                const studio = await env.DB.prepare(
                    'SELECT * FROM studios WHERE email = ? AND password_hash = ?'
                ).bind(email, password).first();

                if (studio) {
                    if (studio.status === 'suspended') {
                        return json({ success: false, error: 'Tài khoản studio đã bị tạm khóa. Vui lòng liên hệ Admin hệ thống!' }, 403);
                    }
                    return json({
                        success: true,
                        role: 'studio',
                        studio: {
                            id: studio.id,
                            slug: studio.slug,
                            name: studio.name,
                            email: studio.email,
                            plan_id: studio.plan_id,
                            status: studio.status,
                            storage_used_bytes: studio.storage_used_bytes,
                            storage_limit_mb: studio.storage_limit_mb
                        },
                        token: 'token_studio_' + studio.id + '_' + Date.now()
                    });
                }
            } else {
                // Fallback demo mock credentials
                if (email === 'admin@studio-a.vn' && password === '123456') {
                    return json({
                        success: true,
                        role: 'studio',
                        studio: {
                            id: 1,
                            slug: 'studio-a',
                            name: 'Studio A - Áo Cưới Paris',
                            email: email,
                            plan_id: 'pro',
                            status: 'active',
                            storage_used_bytes: 1258291200,
                            storage_limit_mb: 51200
                        },
                        token: 'token_studio_1_' + Date.now()
                    });
                }
            }

            return json({ success: false, error: 'Email hoặc mật khẩu không chính xác!' }, 401);
        } catch (e) {
            return json({ success: false, error: e.message }, 400);
        }
    }

    if (action === 'logout') {
        return json({ success: true, message: 'Đã đăng xuất' });
    }

    return json({ success: true, status: 'auth-service-ready' });
}
