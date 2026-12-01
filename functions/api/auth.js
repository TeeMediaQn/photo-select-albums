// Cloudflare Pages Function: /api/auth
import {
    buildClearSessionCookie,
    buildSessionCookie,
    extractSessionToken,
    getJwtSecret,
    hashPassword,
    jsonResponse,
    signJwt,
    verifyJwt,
    verifyPassword
} from './_security.js';

export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const action = (url.searchParams.get('action') || 'me').toLowerCase();

    // If D1 or JWT_SECRET is not provisioned in this environment (e.g. static/KV preview),
    // return a non-error fallback signal so client workspace auth does not trigger HTTP 500.
    const hasJwtSecret = Boolean(env && env.JWT_SECRET && String(env.JWT_SECRET).trim());
    if (!env.DB || !hasJwtSecret) {
        if (action === 'logout') {
            return jsonResponse(
                { success: true, message: 'Đã đăng xuất' },
                200,
                { 'Set-Cookie': buildClearSessionCookie() }
            );
        }
        return jsonResponse(
            {
                success: false,
                serverAuthConfigured: false,
                authenticated: false,
                user: null,
                message: 'Sử dụng xác thực workspace hiện tại.'
            },
            200
        );
    }

    let secret;
    try {
        secret = getJwtSecret(env);
    } catch {
        return jsonResponse({ success: false, error: 'Lỗi cấu hình bảo mật máy chủ.' }, 500);
    }

    if (request.method === 'POST' && action === 'login') {
        try {
            const body = await request.json().catch(() => ({}));
            const email = String(body.email || body.login_id || '').trim().toLowerCase();
            const password = String(body.password || '');

            if (!email || !password) {
                return jsonResponse({ success: false, error: 'Vui lòng nhập email và mật khẩu.' }, 400);
            }
            if (!env.DB) {
                return jsonResponse({ success: false, error: 'Database chưa được kết nối.' }, 503);
            }

            // 1. Check Super Admin table
            const adminUser = await env.DB.prepare(
                'SELECT id, email, password_hash, name, role FROM admin_users WHERE LOWER(email) = ?'
            ).bind(email).first();

            if (adminUser) {
                const check = await verifyPassword(password, adminUser.password_hash);
                if (!check.valid) {
                    return jsonResponse({ success: false, error: 'Email hoặc mật khẩu không chính xác!' }, 401);
                }
                if (check.needsRehash) {
                    const upgraded = await hashPassword(password);
                    await env.DB.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?')
                        .bind(upgraded, adminUser.id)
                        .run();
                }
                const claims = {
                    sub: `admin:${adminUser.id}`,
                    userId: adminUser.id,
                    email: adminUser.email,
                    name: adminUser.name,
                    role: 'superadmin'
                };
                const token = await signJwt(claims, secret);
                return jsonResponse(
                    {
                        success: true,
                        role: 'superadmin',
                        user: {
                            id: adminUser.id,
                            name: adminUser.name,
                            email: adminUser.email,
                            role: 'superadmin',
                            slug: 'admin'
                        }
                    },
                    200,
                    { 'Set-Cookie': buildSessionCookie(token) }
                );
            }

            // 2. Check Studio user table
            const studio = await env.DB.prepare(
                'SELECT id, slug, name, email, phone, password_hash, plan_id, status, storage_used_bytes, storage_limit_mb, logo_url FROM studios WHERE LOWER(email) = ?'
            ).bind(email).first();

            if (studio) {
                const check = await verifyPassword(password, studio.password_hash);
                if (!check.valid) {
                    return jsonResponse({ success: false, error: 'Email hoặc mật khẩu không chính xác!' }, 401);
                }
                if (studio.status === 'suspended') {
                    return jsonResponse({ success: false, error: 'Tài khoản studio đã bị tạm khóa. Vui lòng liên hệ Admin hệ thống!' }, 403);
                }
                if (check.needsRehash) {
                    const upgraded = await hashPassword(password);
                    await env.DB.prepare('UPDATE studios SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
                        .bind(upgraded, studio.id)
                        .run();
                }
                const claims = {
                    sub: `studio:${studio.id}`,
                    studioId: studio.id,
                    slug: studio.slug,
                    email: studio.email,
                    name: studio.name,
                    role: 'studio'
                };
                const token = await signJwt(claims, secret);
                return jsonResponse(
                    {
                        success: true,
                        role: 'studio',
                        studio: {
                            id: studio.id,
                            slug: studio.slug,
                            name: studio.name,
                            email: studio.email,
                            phone: studio.phone || '',
                            plan_id: studio.plan_id,
                            status: studio.status,
                            storage_used_bytes: studio.storage_used_bytes,
                            storage_limit_mb: studio.storage_limit_mb,
                            logo_url: studio.logo_url || ''
                        }
                    },
                    200,
                    { 'Set-Cookie': buildSessionCookie(token) }
                );
            }

            return jsonResponse({ success: false, error: 'Email hoặc mật khẩu không chính xác!' }, 401);
        } catch {
            return jsonResponse({ success: false, error: 'Yêu cầu đăng nhập không hợp lệ.' }, 400);
        }
    }

    if (action === 'logout') {
        return jsonResponse(
            { success: true, message: 'Đã đăng xuất' },
            200,
            { 'Set-Cookie': buildClearSessionCookie() }
        );
    }

    // action === 'me' -> verify JWT session cookie/header
    const token = extractSessionToken(request);
    if (!token) {
        return jsonResponse({ success: false, authenticated: false, user: null }, 401);
    }
    const claims = await verifyJwt(token, secret);
    if (!claims) {
        return jsonResponse(
            { success: false, authenticated: false, user: null },
            401,
            { 'Set-Cookie': buildClearSessionCookie() }
        );
    }

    if (claims.role === 'studio' && env.DB && claims.studioId) {
        const studio = await env.DB.prepare(
            'SELECT id, slug, name, email, phone, plan_id, status, storage_used_bytes, storage_limit_mb, logo_url FROM studios WHERE id = ?'
        ).bind(claims.studioId).first();
        if (!studio || studio.status === 'suspended') {
            return jsonResponse({ success: false, authenticated: false, user: null }, 403);
        }
        return jsonResponse({
            success: true,
            authenticated: true,
            user: {
                id: studio.id,
                slug: studio.slug,
                name: studio.name,
                email: studio.email,
                phone: studio.phone || '',
                role: 'studio',
                plan_id: studio.plan_id,
                status: studio.status,
                storage_used_bytes: studio.storage_used_bytes,
                storage_limit_mb: studio.storage_limit_mb,
                logo_url: studio.logo_url || ''
            }
        });
    }

    return jsonResponse({
        success: true,
        authenticated: true,
        user: {
            id: claims.userId || 0,
            name: claims.name || 'Super Admin',
            email: claims.email || '',
            role: claims.role,
            slug: claims.slug || 'admin'
        }
    });
}
