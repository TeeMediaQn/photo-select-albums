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
import { getPublicSignupStatus } from './_signup-settings.js';

const RESERVED_SLUGS = new Set([
    'admin', 'login', 'register', 'albums', 'portfolio', 'api', 'client',
    'studio-contracts', 'studio-invoices', 'studio-photographers',
    'studio-customers', 'studio-reports', 'photowedding', 'css', 'js',
    'assets', '404', 'index', 'static', 'public', 'app', 'auth'
]);

function normalizeStudioSlug(raw) {
    return String(raw || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
}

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

    if (action === 'signup_status') {
        const status = await getPublicSignupStatus(env);
        return jsonResponse({ success: true, ...status });
    }

    if (request.method === 'POST' && action === 'register') {
        try {
            const signupStatus = await getPublicSignupStatus(env);
            if (!signupStatus.enabled) {
                return jsonResponse({ success: false, code: 'signup_disabled', message: 'Chức năng tự đăng ký hiện đã đóng. Vui lòng liên hệ quản trị viên.' }, 403);
            }
            const origin = request.headers.get('Origin');
            if (origin && origin !== url.origin) {
                return jsonResponse({ success: false, message: 'Nguồn yêu cầu không hợp lệ.' }, 403);
            }
            if (!env.DB) {
                return jsonResponse({ success: false, message: 'Database chưa được kết nối.' }, 503);
            }
            const body = await request.json().catch(() => ({}));
            const name = String(body.name || body.studio_name || '').trim().slice(0, 80);
            const rawSlug = String(body.slug || '').trim() || name;
            const slug = normalizeStudioSlug(rawSlug);
            const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
            const phone = String(body.phone || '').trim().slice(0, 30);
            const phoneDigits = phone.replace(/[^\d]/g, '');
            const password = String(body.password || '');
            const confirmPassword = body.confirm_password !== undefined ? String(body.confirm_password || '') : password;

            if (name.length < 2) {
                return jsonResponse({ success: false, message: 'Vui lòng nhập tên Studio (tối thiểu 2 ký tự).' }, 400);
            }
            if (!slug || slug.length < 2 || RESERVED_SLUGS.has(slug)) {
                return jsonResponse({ success: false, message: 'Đường dẫn Studio (slug) không hợp lệ hoặc trùng đường dẫn hệ thống. Vui lòng chọn tên khác.' }, 400);
            }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                return jsonResponse({ success: false, message: 'Email không đúng định dạng.' }, 400);
            }
            if (phone && (phoneDigits.length < 8 || phoneDigits.length > 15)) {
                return jsonResponse({ success: false, message: 'Số điện thoại không hợp lệ.' }, 400);
            }
            if (password.length < 6 || password.length > 256) {
                return jsonResponse({ success: false, message: 'Mật khẩu phải có từ 6 đến 256 ký tự.' }, 400);
            }
            if (password !== confirmPassword) {
                return jsonResponse({ success: false, message: 'Mật khẩu xác nhận không khớp.' }, 400);
            }

            const [existingStudio, existingAdmin, existingStaff, existingSlug] = await Promise.all([
                env.DB.prepare('SELECT id FROM studios WHERE LOWER(email) = ?').bind(email).first(),
                env.DB.prepare('SELECT id FROM admin_users WHERE LOWER(email) = ?').bind(email).first(),
                env.DB.prepare('SELECT id FROM staff_accounts WHERE LOWER(email) = ?').bind(email).first(),
                env.DB.prepare('SELECT id FROM studios WHERE LOWER(slug) = ?').bind(slug).first()
            ]);

            if (existingStudio || existingAdmin || existingStaff) {
                return jsonResponse({ success: false, message: 'Email này đã được sử dụng trên hệ thống.' }, 409);
            }
            if (existingSlug) {
                return jsonResponse({ success: false, message: `Đường dẫn /${slug} đã có người sử dụng. Vui lòng chọn đường dẫn Studio khác.` }, 409);
            }

            const passwordHash = await hashPassword(password);
            const created = await env.DB.prepare(`
                INSERT INTO studios (slug, name, email, password_hash, phone, plan_id, status, plan_expires_at)
                VALUES (?, ?, ?, ?, ?, 'trial', 'active', unixepoch('now', '+14 days'))
                RETURNING id, slug, name, email, phone, plan_id, plan_expires_at, status, storage_used_bytes, storage_limit_mb, logo_url, session_version
            `).bind(slug, name, email, passwordHash, phone).first();

            if (!created) {
                return jsonResponse({ success: false, message: 'Không thể khởi tạo tài khoản Studio.' }, 500);
            }

            try {
                const admin = await env.DB.prepare('SELECT id FROM admin_users ORDER BY id ASC LIMIT 1').first();
                await env.DB.prepare(
                    'INSERT INTO workspace_notifications(owner_key, title, message) VALUES (?, ?, ?)'
                ).bind(
                    `admin:${admin?.id || 1}`,
                    'Studio mới đăng ký dùng thử 14 ngày',
                    `${name} (/${slug} · ${email}${phone ? ` · ${phone}` : ''}) vừa đăng ký miễn phí gói Dùng thử 14 ngày.`
                ).run();
            } catch {}

            const claims = {
                version: created.session_version ?? 0,
                sub: `studio:${created.id}`,
                studioId: created.id,
                slug: created.slug,
                email: created.email,
                name: created.name,
                role: 'studio'
            };
            const token = await signJwt(claims, secret);
            const studioObj = {
                id: created.id,
                slug: created.slug,
                name: created.name,
                email: created.email,
                phone: created.phone || '',
                role: 'studio',
                plan_id: created.plan_id,
                plan_expires_at: created.plan_expires_at,
                status: created.status,
                storage_used_bytes: created.storage_used_bytes,
                storage_limit_mb: created.storage_limit_mb,
                logo_url: created.logo_url || ''
            };

            return jsonResponse(
                {
                    success: true,
                    role: 'studio',
                    studio: studioObj,
                    user: studioObj,
                    message: 'Đăng ký thành công! Tài khoản Dùng thử 14 ngày miễn phí đã sẵn sàng.'
                },
                201,
                { 'Set-Cookie': buildSessionCookie(token) }
            );
        } catch {
            return jsonResponse({ success: false, message: 'Không thể đăng ký tài khoản. Vui lòng thử lại sau.' }, 500);
        }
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
        if (!studio || studio.status !== 'active') {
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
