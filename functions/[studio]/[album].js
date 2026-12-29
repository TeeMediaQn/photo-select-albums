// Cloudflare Pages Dynamic Route: /:studio/:subpage (e.g. /studio-a/albums, /studio-a/customers)
export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const studio = String(context.params.studio || '').toLowerCase();
    const sub = String(context.params.album || '').toLowerCase().replace(/\.html$/, '');

    const reserved = new Set(['admin', 'album', 'og', 'api', 'css', 'js', 'photowedding']);
    if (reserved.has(studio)) {
        return env.ASSETS.fetch(request);
    }

    if (!studio || studio.includes('.') || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(studio) || /\.(php|env|xml|txt|ico|map|json|js|css|png|jpg|svg|webp)$/i.test(sub)) {
        return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'public, max-age=3600' } });
    }

    const pageMap = {
        'index': '/index.html',
        'home': '/index.html',
        'albums': '/albums.html',
        'studio-contracts': '/studio-contracts.html',
        'contracts': '/studio-contracts.html',
        'studio-invoices': '/studio-invoices.html',
        'invoices': '/studio-invoices.html',
        'studio-photographers': '/studio-photographers.html',
        'team': '/studio-photographers.html',
        'studio-customers': '/studio-customers.html',
        'customers': '/studio-customers.html',
        'studio-reports': '/studio-reports.html',
        'reports': '/studio-reports.html',
        'portfolio': '/portfolio.html'
    };

    const targetPage = pageMap[sub];
    if (targetPage) {
        const redirectUrl = new URL(targetPage.replace(/\.html$/, ''), url.origin);
        redirectUrl.searchParams.set('studio', studio);
        return Response.redirect(redirectUrl.toString(), 302);
    }

    // Treat /:studio/:album-slug as customer album share link on original TEEMEDIA index.html
    const shareUrl = new URL('/', url.origin);
    shareUrl.searchParams.set('a', sub);
    shareUrl.searchParams.set('studio', studio);
    return Response.redirect(shareUrl.toString(), 302);
}
