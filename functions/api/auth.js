// Cloudflare Pages Function: /api/auth
import {
    STUDIO_PLAN_EXPIRED,
    getStaffSessionUser,
    buildClearSessionCookie,
    buildSessionCookie,
    extractSessionToken,
    getJwtSecret,
    hashPassword,
    jsonResponse,
    signJwt,
    verifyAccountSession,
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
                'SELECT id, email, password_hash, session_version, name, role FROM admin_users WHERE LOWER(email) = ?'
            ).bind(email).first();

            if (adminUser) {
                const check = await verifyPassword(password, adminUser.password_hash);
                if (!check.valid) {
                    return jsonResponse({ success: false, error: 'Email hoặc mật khẩu không chính xác!' }, 401);
                }
                if (check.needsRehash) {
                    const upgraded = await hashPassword(password);
                    const changed = await env.DB.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ? AND password_hash = ?')
                        .bind(upgraded, adminUser.id, adminUser.password_hash)
                        .run();
                    if (!changed.meta.changes) return jsonResponse({success:false}, 401);
                    adminUser.session_version++;
                }
                const claims = {
                    version: adminUser.session_version,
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
                'SELECT id, slug, name, email, phone, password_hash, session_version, plan_id, plan_expires_at, status, storage_used_bytes, storage_limit_mb, logo_url FROM studios WHERE LOWER(email) = ?'
            ).bind(email).first();

            if (studio) {
                const check = await verifyPassword(password, studio.password_hash);
                if (!check.valid) {
                    return jsonResponse({ success: false, error: 'Email hoặc mật khẩu không chính xác!' }, 401);
                }
                if (studio.status === 'suspended') {
                    return jsonResponse({ success: false, error: 'Tài khoản studio đã bị tạm khóa. Vui lòng liên hệ Admin hệ thống!' }, 403);
                }
                if (studio.plan_expires_at != null && studio.plan_expires_at * 1000 <= Date.now()) {
                    return jsonResponse({ success: false, error: STUDIO_PLAN_EXPIRED }, 403, { 'Set-Cookie': buildClearSessionCookie() });
                }
                if (check.needsRehash) {
                    const upgraded = await hashPassword(password);
                    const changed = await env.DB.prepare('UPDATE studios SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND password_hash = ?')
                        .bind(upgraded, studio.id, studio.password_hash)
                        .run();
                    if (!changed.meta.changes) return jsonResponse({success:false}, 401);
                    studio.session_version++;
                }
                const claims = {
                    version: studio.session_version,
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
                            plan_expires_at: studio.plan_expires_at,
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

            const staff = await env.DB.prepare("SELECT * FROM staff_accounts WHERE email=? AND status='active'").bind(email).first();
            if (staff && (await verifyPassword(password,staff.password_hash)).valid) {
                const claims={role:'studio',staffId:staff.id,sub:'staff:'+staff.id,version:staff.session_version};
                const user=await getStaffSessionUser(env,staff);
                if (!user) return jsonResponse({success:false,error:'Studio đã hết hạn hoặc bị tạm khóa. Vui lòng liên hệ quản trị viên.'},403,{'Set-Cookie':buildClearSessionCookie()});
                const token=await signJwt(claims,secret);
                return jsonResponse({success:true,user,role:'studio'},200,{'Set-Cookie':buildSessionCookie(token)});
            }
            return jsonResponse({ success: false, error: 'Email hoặc mật khẩu không chính xác!' }, 401);
        } catch {
            return jsonResponse({ success: false, error: 'Yêu cầu đăng nhập không hợp lệ.' }, 400);
        }
    }

    if (request.method === 'POST' && action === 'change_password') {
        const claims = await verifyAccountSession(extractSessionToken(request), env);
        if (!claims) return jsonResponse({success:false, message:'Vui lòng đăng nhập lại.'}, 401);
        const body = await request.json();
        if (typeof body.new_password !== 'string' || body.new_password.length < 6 ||
            body.new_password.length > 256 || body.new_password !== body.confirm_password ||
            body.new_password === body.old_password) {
            return jsonResponse({success:false, message:'Mật khẩu mới không hợp lệ.'}, 400);
        }
        const admin = claims.role === 'superadmin';
        const table = claims.staffId ? 'staff_accounts' : admin ? 'admin_users' : 'studios';
        const id = claims.staffId || (admin ? claims.userId : claims.studioId);
        const row = await env.DB.prepare('SELECT password_hash, session_version FROM ' + table + ' WHERE id = ?').bind(id).first();
        if (!row || Number(claims.version ?? 0) !== row.session_version || !(await verifyPassword(String(body.old_password || ''), row.password_hash)).valid) {
            return jsonResponse({success:false, message:'Mật khẩu hiện tại không đúng.'}, 403);
        }
        const result = await env.DB.prepare('UPDATE ' + table + ' SET password_hash = ? WHERE id = ? AND password_hash = ? AND session_version = ?')
            .bind(await hashPassword(body.new_password), id, row.password_hash, row.session_version).run();
        if (!result.meta.changes) return jsonResponse({success:false, message:'Vui lòng đăng nhập lại.'}, 409);
        const token = await signJwt({...claims, version:row.session_version + 1}, secret);
        return jsonResponse({success:true}, 200, {'Set-Cookie':buildSessionCookie(token)});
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
    const claims = await verifyAccountSession(token, env);
    if (!claims) {
        return jsonResponse(
            { success: false, authenticated: false, user: null },
            401,
            { 'Set-Cookie': buildClearSessionCookie() }
        );
    }

    if (claims.staffId) {
        const staff=await env.DB.prepare('SELECT * FROM staff_accounts WHERE id=?').bind(claims.staffId).first();
        return jsonResponse({success:true,authenticated:true,user:await getStaffSessionUser(env,staff)});
    }

    if (claims.role === 'studio' && env.DB && claims.studioId) {
        const studio = await env.DB.prepare(
            'SELECT id, slug, name, email, phone, plan_id, plan_expires_at, status, storage_used_bytes, storage_limit_mb, logo_url FROM studios WHERE id = ?'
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
                plan_expires_at: studio.plan_expires_at,
                status: studio.status,
                storage_used_bytes: studio.storage_used_bytes,
                storage_limit_mb: studio.storage_limit_mb,
                logo_url: studio.logo_url || ''
            }
        });
    }

    const adminProfile = await env.DB.prepare('SELECT name,phone,logo_url FROM admin_users WHERE id=?').bind(claims.userId).first();
    return jsonResponse({
        success: true,
        authenticated: true,
        user: {
            phone: adminProfile.phone, logo_url:adminProfile.logo_url,
            id: claims.userId || 0,
            name: adminProfile.name,
            email: claims.email || '',
            role: claims.role,
            slug: claims.slug || 'admin'
        }
    });
}
