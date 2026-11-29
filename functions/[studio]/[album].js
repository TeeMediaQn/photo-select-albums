// Cloudflare Pages Dynamic Route: /:studio/:album (e.g. /studio-a/minh-lan-dalat)
export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const { studio, album } = context.params;

    const reserved = ['admin', 'studio', 'client', 'api', 'css', 'js', 'photowedding'];
    if (reserved.includes(String(studio).toLowerCase())) {
        return env.ASSETS.fetch(request);
    }

    const assetUrl = new URL('/client/index.html', url.origin);
    assetUrl.searchParams.set('studio', studio);
    assetUrl.searchParams.set('album', album);
    return env.ASSETS.fetch(new Request(assetUrl.toString(), request));
}
