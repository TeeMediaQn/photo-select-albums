// Helper to fetch an HTML asset from Cloudflare Pages ASSETS following any internal Pretty-URL 308 redirect
async function serveHtmlAsset(env, origin, paths) {
    for (const p of paths) {
        let res = await env.ASSETS.fetch(new Request(new URL(p, origin).toString()));
        if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get('location');
            if (loc) {
                res = await env.ASSETS.fetch(new Request(new URL(loc, origin).toString()));
            }
        }
        if (res.ok) {
            return new Response(res.body, {
                status: 200,
                headers: {
                    'Content-Type': 'text/html; charset=utf-8',
                    'Cache-Control': 'no-cache, no-store, must-revalidate'
                }
            });
        }
    }
    return new Response('Not Found', { status: 404 });
}

export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const slug = String(context.params.studio || '').toLowerCase();

    if (slug === 'admin' || slug === 'admin.html') {
        return serveHtmlAsset(env, url.origin, ['/admin.html', '/admin']);
    }

    const reserved = new Set([
        'index', 'index.html', 'albums', 'albums.html',
        'portfolio', 'portfolio.html', 'login', 'login.html',
        'studio-contracts', 'studio-contracts.html', 'contracts',
        'studio-invoices', 'studio-invoices.html', 'invoices',
        'studio-photographers', 'studio-photographers.html', 'team',
        'studio-customers', 'studio-customers.html', 'customers',
        'studio-reports', 'studio-reports.html', 'reports',
        '404', '404.html', 'album', 'og', 'api', 'css', 'js', 'photowedding'
    ]);

    if (reserved.has(slug)) {
        return env.ASSETS.fetch(request);
    }

    // Reject file-like / bot probe paths (e.g. .env, wp-login.php, xmlrpc.php, apple-touch-icon.png)
    if (!slug || slug.includes('.') || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(slug)) {
        return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'public, max-age=3600' } });
    }

    // If someone opens /:studio?share=... or /:studio?a=..., forward cleanly to customer gallery at root /
    if (url.searchParams.has('share') || url.searchParams.has('a') || url.searchParams.has('s')) {
        const shareUrl = new URL('/', url.origin);
        shareUrl.search = url.search;
        return Response.redirect(shareUrl.toString(), 302);
    }

    // Serve the original TEEMEDIA Studio workspace (albums.html) directly at /:studio with HTTP 200
    return serveHtmlAsset(env, url.origin, ['/albums.html', '/albums']);
}
