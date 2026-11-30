// Cloudflare Pages API Auth & RBAC Middleware
// Protects all /api/admin/* and /api/studio/* endpoints with server-verified HS256 JWT.
import { extractSessionToken, getJwtSecret, verifyJwt, jsonResponse } from './_security.js';

export async function onRequest(context) {
    const { request, env, next } = context;
    if (request.method === 'OPTIONS') {
        return next();
    }

    const url = new URL(request.url);
    const path = url.pathname.toLowerCase();

    const isAdminRoute = path.startsWith('/api/admin/');
    const isStudioRoute = path.startsWith('/api/studio/');

    if (!isAdminRoute && !isStudioRoute) {
        return next();
    }

    let secret;
    try {
        secret = getJwtSecret(env);
    } catch {
        return jsonResponse({ success: false, error: 'Lỗi cấu hình bảo mật máy chủ.' }, 500);
    }

    const token = extractSessionToken(request);
    if (!token) {
        return jsonResponse({ success: false, error: 'Yêu cầu đăng nhập để truy cập tài nguyên này.' }, 401);
    }

    const claims = await verifyJwt(token, secret);
    if (!claims || !claims.role) {
        return jsonResponse({ success: false, error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' }, 401);
    }

    if (isAdminRoute && claims.role !== 'superadmin') {
        return jsonResponse({ success: false, error: 'Không có quyền quản trị hệ thống.' }, 403);
    }

    if (isStudioRoute && claims.role !== 'studio' && claims.role !== 'superadmin') {
        return jsonResponse({ success: false, error: 'Không có quyền truy cập không gian Studio.' }, 403);
    }

    // Verify studio is still active in DB if studio user
    if (claims.role === 'studio' && env.DB && claims.studioId) {
        const studio = await env.DB.prepare('SELECT id, slug, status FROM studios WHERE id = ?')
            .bind(claims.studioId)
            .first();
        if (!studio || studio.status === 'suspended') {
            return jsonResponse({ success: false, error: 'Tài khoản Studio không tồn tại hoặc đang bị tạm khóa.' }, 403);
        }
    }

    context.data = context.data || {};
    context.data.auth = claims;
    return next();
}
