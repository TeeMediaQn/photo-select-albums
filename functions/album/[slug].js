import {
    extractShareCodeFromSlug,
    findActiveAlbumByCode,
    renderSharedAlbumPage
} from '../api/_share-og.js';

async function handleAlbumRequest(context) {
    const { request, env, params } = context;
    const url = new URL(request.url);
    const slug = String(params?.slug || '').trim();

    if (!env.DB) {
        return renderSharedAlbumPage({ request, env, includeBaseTag: true, invalid: true });
    }

    const code = extractShareCodeFromSlug(slug);
    if (!code) {
        return renderSharedAlbumPage({ request, env, includeBaseTag: true, invalid: true });
    }

    const album = await findActiveAlbumByCode(env.DB, code).catch(() => null);
    if (!album) {
        return renderSharedAlbumPage({ request, env, includeBaseTag: true, invalid: true });
    }

    const passcodeHash = (url.searchParams.get('k') || '').trim();
    const canonical = new URL(url.pathname, url.origin);
    if (/^[a-f0-9]{64}$/i.test(passcodeHash)) {
        canonical.searchParams.set('k', passcodeHash.toLowerCase());
    }

    return renderSharedAlbumPage({
        request,
        env,
        waitUntil: context.waitUntil,
        album,
        passcodeHash,
        canonicalUrl: canonical.toString(),
        includeBaseTag: true
    });
}

export async function onRequestGet(context) {
    return handleAlbumRequest(context);
}

export async function onRequestHead(context) {
    return handleAlbumRequest(context);
}
