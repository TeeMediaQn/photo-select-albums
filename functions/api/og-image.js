import { loadOwnerStudioBrand } from './client/drive-album-permission.js';

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp)$/i;
const IMAGE_MIME_ALLOWED = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);

async function findFirstDriveImage(folderId, apiKey) {
    if (!folderId) return null;

    if (apiKey) {
        try {
            const q = encodeURIComponent(`'${folderId}' in parents and mimeType contains 'image/' and trashed = false`);
            const apiUrl = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,mimeType,thumbnailLink)&pageSize=5&orderBy=name&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(apiKey)}`;
            const res = await fetch(apiUrl, { cf: { cacheTtl: 600, cacheEverything: true } });
            if (res.ok) {
                const data = await res.json().catch(() => null);
                const first = Array.isArray(data?.files) ? data.files.find(f => f && f.id) : null;
                if (first) return first;
            }
        } catch {}
    }

    try {
        const embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#grid`;
        const res = await fetch(embedUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'
            }
        });
        if (!res.ok) return null;
        const html = await res.text().catch(() => '');
        const entryRegex = /id="entry-([a-zA-Z0-9_-]{10,})"([\s\S]*?)(?=id="entry-[a-zA-Z0-9_-]{10,}"|<\/body>|$)/gi;
        let match;
        while ((match = entryRegex.exec(html)) !== null) {
            const id = match[1];
            const block = match[2] || '';
            if (/drive\/folders\/|folderview/i.test(block)) continue;
            const titleMatch = block.match(/class="flip-entry-title"[^>]*>([\s\S]*?)<\/div>/i);
            const name = titleMatch ? titleMatch[1].replace(/<[^>]*>/g, '').trim() : '';
            if (!name || IMAGE_EXT_RE.test(name)) {
                return { id, name, thumbnailLink: '' };
            }
        }
    } catch {}

    return null;
}

async function fetchDriveCoverImage(file) {
    if (!file?.id) return null;
    const candidates = [
        `https://lh3.googleusercontent.com/d/${encodeURIComponent(file.id)}=w1200-h630-c`,
        `https://lh3.googleusercontent.com/d/${encodeURIComponent(file.id)}=w1200`
    ];
    if (file.thumbnailLink) {
        candidates.push(String(file.thumbnailLink).replace(/=[sw]\d+.*$/, '=w1200'));
    }

    for (const imgUrl of candidates) {
        try {
            const res = await fetch(imgUrl, {
                redirect: 'follow',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                    'Accept': 'image/jpeg,image/png,image/*;q=0.8'
                }
            });
            const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
            if (res.ok && IMAGE_MIME_ALLOWED.has(ct)) {
                const bytes = new Uint8Array(await res.arrayBuffer());
                if (bytes.byteLength > 200) {
                    return { bytes, contentType: ct === 'image/jpg' ? 'image/jpeg' : ct };
                }
            }
        } catch {}
    }
    return null;
}

function decodeDataUrlImage(dataUrl) {
    const match = String(dataUrl || '').trim().match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) return null;
    try {
        const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
        const cleaned = match[2].replace(/\s+/g, '');
        if (cleaned.length > 4_000_000) return null;
        const binary = atob(cleaned);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
            bytes[i] = binary.charCodeAt(i);
        }
        return { bytes, contentType: mime };
    } catch {
        return null;
    }
}

async function resolveStudioLogoImage(logo, origin) {
    const raw = String(logo || '').trim();
    if (!raw) return null;

    if (raw.startsWith('data:image/')) {
        return decodeDataUrlImage(raw);
    }

    if (/^https:\/\//i.test(raw) || /^\/[^/]/.test(raw)) {
        try {
            const target = new URL(raw, origin);
            if (target.protocol !== 'https:') return null;
            const res = await fetch(target.toString(), { redirect: 'follow' });
            const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
            if (res.ok && IMAGE_MIME_ALLOWED.has(ct)) {
                const bytes = new Uint8Array(await res.arrayBuffer());
                if (bytes.byteLength > 100) {
                    return { bytes, contentType: ct === 'image/jpg' ? 'image/jpeg' : ct };
                }
            }
        } catch {}
    }
    return null;
}

async function fetchDefaultBrandFallback(env, origin) {
    try {
        const res = await env.ASSETS.fetch(new Request(new URL('/photowedding/logo/photo-select-logo-mark.png', origin).toString()));
        if (res.ok) {
            const bytes = new Uint8Array(await res.arrayBuffer());
            if (bytes.byteLength > 100) {
                return { bytes, contentType: 'image/png' };
            }
        }
    } catch {}
    return null;
}

function buildImageResponse(payload, isHead) {
    const headers = {
        'Content-Type': payload.contentType,
        'Content-Length': String(payload.bytes.byteLength),
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
        'Access-Control-Allow-Origin': '*',
        'X-Content-Type-Options': 'nosniff'
    };
    return new Response(isHead ? null : payload.bytes, { status: 200, headers });
}

export async function serveOgImageByKey({ request, env, waitUntil, shareKey, isProtected, cacheUrl }) {
    const url = new URL(cacheUrl || request.url);
    const isHead = request.method === 'HEAD';
    const cleanKey = String(shareKey || '').trim().toLowerCase();

    if (!/^[a-f0-9]{32}$/.test(cleanKey) || !env.DB) {
        const fallback = await fetchDefaultBrandFallback(env, url.origin);
        if (fallback) return buildImageResponse(fallback, isHead);
        return new Response('Not Found', { status: 404 });
    }

    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const cacheKey = new Request(url.toString(), { method: 'GET' });
    if (cache && !isHead) {
        const cached = await cache.match(cacheKey).catch(() => null);
        if (cached) return cached;
    }

    const album = await env.DB.prepare(
        'SELECT folder_id, owner_key FROM drive_albums WHERE share_key = ? AND deleted_at IS NULL'
    ).bind(cleanKey).first().catch(() => null);

    let imagePayload = null;
    if (album && !isProtected) {
        const firstImage = await findFirstDriveImage(album.folder_id, env.GOOGLE_DRIVE_API_KEY || '');
        if (firstImage) {
            imagePayload = await fetchDriveCoverImage(firstImage);
        }
    }

    if (!imagePayload && album) {
        const owner = await loadOwnerStudioBrand(env.DB, album.owner_key).catch(() => null);
        if (owner?.logo) {
            imagePayload = await resolveStudioLogoImage(owner.logo, url.origin);
        }
    }

    if (!imagePayload) {
        imagePayload = await fetchDefaultBrandFallback(env, url.origin);
    }

    if (!imagePayload) {
        return new Response('Not Found', { status: 404 });
    }

    const response = buildImageResponse(imagePayload, isHead);
    if (cache && !isHead) {
        const putPromise = cache.put(cacheKey, response.clone()).catch(() => {});
        if (typeof waitUntil === 'function') waitUntil(putPromise);
        else await putPromise;
    }
    return response;
}

async function handleApiOgImage(context) {
    const url = new URL(context.request.url);
    return serveOgImageByKey({
        request: context.request,
        env: context.env,
        waitUntil: context.waitUntil,
        shareKey: url.searchParams.get('key') || '',
        isProtected: url.searchParams.get('p') === '1',
        cacheUrl: url.toString()
    });
}

export async function onRequestGet(context) {
    return handleApiOgImage(context);
}

export async function onRequestHead(context) {
    return handleApiOgImage(context);
}
