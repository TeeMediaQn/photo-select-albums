// Cloudflare Pages Dynamic Route: /:studio (e.g. /studio-a, /teemedia)
// Serves the original TEEMEDIA Studio Workspace (albums.html) scoped to /:studio
export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const slug = String(context.params.studio || '').toLowerCase();

    const reserved = new Set([
        'admin', 'admin.html', 'index', 'index.html', 'albums', 'albums.html',
        'portfolio', 'portfolio.html', 'login', 'login.html',
        'studio-contracts', 'studio-contracts.html', 'contracts',
        'studio-invoices', 'studio-invoices.html', 'invoices',
        'studio-photographers', 'studio-photographers.html', 'team',
        'studio-customers', 'studio-customers.html', 'customers',
        'studio-reports', 'studio-reports.html', 'reports',
        '404.html', 'api', 'css', 'js', 'photowedding'
    ]);

    if (reserved.has(slug)) {
        return env.ASSETS.fetch(request);
    }

    // Serve the original TEEMEDIA Studio workspace (albums.html) for /:studio
    const assetUrl = new URL('/albums.html', url.origin);
    assetUrl.searchParams.set('studio', slug);
    return env.ASSETS.fetch(new Request(assetUrl.toString(), request));
}
