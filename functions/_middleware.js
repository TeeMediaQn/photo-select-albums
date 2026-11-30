// Cloudflare Pages Functions Global Middleware
// Enforces strict CORS allowlist and security headers.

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

export async function onRequest(context) {
    const { request, next } = context;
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
        const response = await next();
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
            headers: newHeaders,
        });
    } catch (err) {
        const headers = {
            'Content-Type': 'application/json',
            'Vary': 'Origin'
        };
        if (allowedOrigin) {
            headers['Access-Control-Allow-Origin'] = allowedOrigin;
            headers['Access-Control-Allow-Credentials'] = 'true';
        }
        return new Response(JSON.stringify({ error: 'Internal Server Error' }), {
            status: 500,
            headers,
        });
    }
}
