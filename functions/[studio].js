// Cloudflare Pages Dynamic Route: /:studio (e.g. /studio-a, /teemedia)
export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const slug = context.params.studio;

    // Reserved static names that shouldn't be treated as studio slugs
    const reserved = ['admin', 'studio', 'client', 'api', 'css', 'js', 'photowedding', 'login', 'albums', 'portfolio'];
    if (reserved.includes(String(slug).toLowerCase())) {
        return env.ASSETS.fetch(request);
    }

    // Serve the Studio Admin portal for /:studio
    const assetUrl = new URL('/studio/index.html', url.origin);
    assetUrl.searchParams.set('studio', slug);
    return env.ASSETS.fetch(new Request(assetUrl.toString(), request));
}
