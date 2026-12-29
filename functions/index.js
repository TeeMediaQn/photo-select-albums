import {
    decodeLegacyShareToken,
    renderSharedAlbumPage
} from './api/_share-og.js';

export async function onRequest(context) {
    const { request, env, waitUntil } = context;
    const url = new URL(request.url);
    const token = url.searchParams.get('share') || '';

    if ((request.method !== 'GET' && request.method !== 'HEAD') || !env.DB || !token.startsWith('v1.')) {
        return env.ASSETS.fetch(request);
    }

    const decoded = decodeLegacyShareToken(token);
    const shareKey = String(decoded?.p || '').trim().toLowerCase();
    const folderId = String(decoded?.f || '').trim();
    if (!/^[a-f0-9]{32}$/.test(shareKey) || !folderId) {
        return env.ASSETS.fetch(request);
    }

    const album = await env.DB.prepare(
        'SELECT id, folder_id, album_name, allow_save, owner_key, share_key FROM drive_albums WHERE share_key = ? AND folder_id = ? AND deleted_at IS NULL'
    ).bind(shareKey, folderId).first().catch(() => null);

    if (!album) {
        return env.ASSETS.fetch(request);
    }

    return renderSharedAlbumPage({
        request,
        env,
        waitUntil,
        album,
        passcodeHash: String(decoded?.ch || '').trim(),
        canonicalUrl: url.toString(),
        includeBaseTag: false
    });
}
