// Cloudflare Pages API CORS, Security Headers & RBAC Middleware
// Runs only under /api/* so static assets never invoke Pages Functions.
import { extractSessionToken, getJwtSecret, verifyAccountSession, jsonResponse } from './_security.js';

function resolveAllowedOrigin(request) {
    const origin = request.headers.get('Origin') || '';
    if (!origin) return '';
    try {
        const u = new URL(origin);
        const host = u.hostname.toLowerCase();
        if (
            host === 'picflowpro.pages.dev' ||
            host.endsWith('.picflowpro.pages.dev') ||
            host === 'localhost' ||
            host === '127.0.0.1'
        ) {
            return origin;
        }
    } catch {}
    return '';
}

function applyApiHeaders(response, allowedOrigin) {
    const newHeaders = new Headers(response.headers);
    newHeaders.delete('Access-Control-Allow-Origin');
    if (allowedOrigin) {
        newHeaders.set('Access-Control-Allow-Origin', allowedOrigin);
        newHeaders.set('Access-Control-Allow-Credentials', 'true');
    }
    newHeaders.set('Vary', 'Origin');
    newHeaders.set('X-Content-Type-Options', 'nosniff');
    newHeaders.set('X-Frame-Options', 'SAMEORIGIN');
    newHeaders.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: newHeaders
    });
}

export async function onRequest(context) {
    const { request, env, next } = context;
    const allowedOrigin = resolveAllowedOrigin(request);

    if (request.method === 'OPTIONS') {
        const headers = {
            'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, X-Album-Pin',
            'Access-Control-Max-Age': '86400',
            'Vary': 'Origin'
        };
        if (allowedOrigin) {
            headers['Access-Control-Allow-Origin'] = allowedOrigin;
            headers['Access-Control-Allow-Credentials'] = 'true';
        }
        return new Response(null, { status: 204, headers });
    }

    try {
        const url = new URL(request.url);
        const path = url.pathname.toLowerCase();

        const isAdminRoute = path.startsWith('/api/admin/');
        const isStudioRoute = path.startsWith('/api/studio/');

        if (isAdminRoute || isStudioRoute) {
            try {
                getJwtSecret(env);
            } catch {
                return applyApiHeaders(jsonResponse({ success: false, error: 'Lỗi cấu hình bảo mật máy chủ.' }, 500), allowedOrigin);
            }

            const token = extractSessionToken(request);
            if (!token) {
                return applyApiHeaders(jsonResponse({ success: false, error: 'Yêu cầu đăng nhập để truy cập tài nguyên này.' }, 401), allowedOrigin);
            }

            const claims = await verifyAccountSession(token, env);
            if (!claims || !claims.role) {
                return applyApiHeaders(jsonResponse({ success: false, error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' }, 401), allowedOrigin);
            }

            if (claims.staffId && isStudioRoute && !['/api/studio/drive-albums', '/api/studio/workspace'].includes(path)) {
                return applyApiHeaders(jsonResponse({ success: false }, 403), allowedOrigin);
            }
            if (isAdminRoute && claims.role !== 'superadmin') {
                return applyApiHeaders(jsonResponse({ success: false, error: 'Không có quyền quản trị hệ thống.' }, 403), allowedOrigin);
            }

            if (isStudioRoute && claims.role !== 'studio' && claims.role !== 'superadmin') {
                return applyApiHeaders(jsonResponse({ success: false, error: 'Không có quyền truy cập không gian Studio.' }, 403), allowedOrigin);
            }

            context.data = context.data || {};
            context.data.auth = claims;
        }

        const response = await next();
        return applyApiHeaders(response, allowedOrigin);
    } catch {
        const headers = {
            'Content-Type': 'application/json; charset=utf-8',
            'Vary': 'Origin'
        };
        if (allowedOrigin) {
            headers['Access-Control-Allow-Origin'] = allowedOrigin;
            headers['Access-Control-Allow-Credentials'] = 'true';
        }
        return new Response(JSON.stringify({ error: 'Internal Server Error' }), {
            status: 500,
            headers
        });
    }
}
