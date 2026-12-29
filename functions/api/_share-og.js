import { loadOwnerStudioBrand } from './client/drive-album-permission.js';
import { serveOgImageByKey } from './og-image.js';

export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function safeJsonForScript(obj) {
    return JSON.stringify(obj)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}

export function slugifyAlbumTitle(name) {
    const slug = String(name || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'd')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 56)
        .replace(/-+$/, '');
    return slug || 'album-anh';
}

export function buildAlbumShareSlug(albumName, shareKey) {
    const shortKey = String(shareKey || '').trim().toLowerCase().slice(0, 10);
    const titleSlug = slugifyAlbumTitle(albumName);
    return shortKey ? `${titleSlug}-${shortKey}` : titleSlug;
}

export function extractShareCodeFromSlug(slug) {
    const raw = String(slug || '').trim().toLowerCase();
    const match = raw.match(/(?:^|-)([a-f0-9]{8,32})$/i);
    return match ? match[1].toLowerCase() : '';
}

export function decodeLegacyShareToken(token) {
    if (!/^v1\.[\w-]{1,8192}$/.test(String(token || ''))) return null;
    try {
        let base64 = token.slice(3).replace(/-/g, '+').replace(/_/g, '/');
        const pad = (4 - (base64.length % 4)) % 4;
        if (pad) base64 += '='.repeat(pad);
        const binary = atob(base64);
        const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
        const parsed = JSON.parse(new TextDecoder().decode(bytes));
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
}

export async function findActiveAlbumByCode(db, code) {
    const clean = String(code || '').trim().toLowerCase();
    if (!/^[a-f0-9]{8,32}$/.test(clean) || !db) return null;
    if (clean.length === 32) {
        return db.prepare(
            'SELECT id, folder_id, album_name, allow_save, owner_key, share_key FROM drive_albums WHERE share_key = ? AND deleted_at IS NULL'
        ).bind(clean).first();
    }
    const { results } = await db.prepare(
        'SELECT id, folder_id, album_name, allow_save, owner_key, share_key FROM drive_albums WHERE share_key LIKE ? AND deleted_at IS NULL LIMIT 2'
    ).bind(`${clean}%`).all();
    if (!Array.isArray(results) || results.length !== 1) return null;
    return results[0];
}

export async function fetchIndexHtmlAsset(env, origin) {
    for (const candidate of ['/index.html', '/']) {
        let res = await env.ASSETS.fetch(new Request(new URL(candidate, origin).toString()));
        if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get('location');
            if (loc) {
                res = await env.ASSETS.fetch(new Request(new URL(loc, origin).toString()));
            }
        }
        if (res.ok) {
            return res.text();
        }
    }
    return null;
}

const SOCIAL_BOT_RE = /(zalo|facebookexternalhit|facebot|twitterbot|telegrambot|discordbot|whatsapp|slackbot|linkedinbot|viber|line\/|kakaotalk|skypeuripreview|applebot|pinterest|embedly|quora link preview|outbrain|vkshare)/i;

function isSocialPreviewBot(request) {
    const ua = request.headers.get('User-Agent') || '';
    return SOCIAL_BOT_RE.test(ua);
}

function buildLightweightBotHtml({ escTitle, escStudio, escDesc, escUrl, escImg }) {
    return `<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="UTF-8">
    <title>${escTitle}</title>
    <meta name="description" content="${escDesc}">
    <link rel="canonical" href="${escUrl}">
    <meta itemprop="name" content="${escTitle}">
    <meta itemprop="description" content="${escDesc}">
    <meta itemprop="image" content="${escImg}">
    <meta property="og:type" content="website">
    <meta property="og:locale" content="vi_VN">
    <meta property="og:site_name" content="${escStudio}">
    <meta property="og:url" content="${escUrl}">
    <meta property="og:title" content="${escTitle}">
    <meta property="og:description" content="${escDesc}">
    <meta property="og:image" content="${escImg}">
    <meta property="og:image:secure_url" content="${escImg}">
    <meta property="og:image:type" content="image/jpeg">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="${escTitle}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escTitle}">
    <meta name="twitter:description" content="${escDesc}">
    <meta name="twitter:image" content="${escImg}">
</head>
<body>
    <h1>${escTitle}</h1>
    <p>${escDesc}</p>
    <img src="${escImg}" alt="${escTitle}" width="1200" height="630">
</body>
</html>`;
}

function stripNoCacheMetaTags(html) {
    return html
        .replace(/<!--\s*CHỐNG CACHE TOÀN TRANG\s*-->\s*/gi, '')
        .replace(/<meta\s+http-equiv="(?:Cache-Control|Pragma|Expires)"[^>]*>\s*/gi, '');
}

export async function renderSharedAlbumPage({
    request,
    env,
    waitUntil,
    album = null,
    passcodeHash = '',
    canonicalUrl = '',
    includeBaseTag = false,
    invalid = false
}) {
    const url = new URL(request.url);
    const htmlSource = await fetchIndexHtmlAsset(env, url.origin);
    if (!htmlSource) {
        return new Response('Not Found', { status: 404 });
    }

    let html = stripNoCacheMetaTags(htmlSource);
    if (includeBaseTag && !/<base\b/i.test(html)) {
        html = html.replace(/<meta\s+charset="[^"]*"[^>]*>/i, match => `${match}\n    <base href="/">`);
    }

    if (invalid || !album) {
        const invalidMeta = [
            '<title>Liên kết album không hợp lệ — PicFlow Pro</title>',
            '<meta property="og:title" content="Liên kết album không hợp lệ">',
            '<meta property="og:description" content="Đường dẫn chia sẻ album này không còn tồn tại hoặc đã hết hạn.">',
            '<script>window.__SHARED_ALBUM_INVALID__ = true;</script>'
        ].join('\n    ');
        html = html.replace(/<title>[\s\S]*?<\/title>/i, () => invalidMeta);
        const headers = {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Frame-Options': 'SAMEORIGIN',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'strict-origin-when-cross-origin'
        };
        return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
    }

    const owner = await loadOwnerStudioBrand(env.DB, album.owner_key).catch(() => null);
    const studioName = String(owner?.name || 'PicFlow Studio').trim() || 'PicFlow Studio';
    const albumName = String(album.album_name || 'Album ảnh').trim() || 'Album ảnh';
    const cleanPasscode = /^[a-f0-9]{64}$/i.test(String(passcodeHash || '').trim())
        ? String(passcodeHash).trim().toLowerCase()
        : '';

    const fullTitle = `${albumName} — ${studioName}`;
    const description = Number(album.allow_save) === 1
        ? `Album ảnh trực tuyến từ ${studioName} · Xem, chọn ảnh yêu thích và tải ảnh chất lượng gốc.`
        : `Album ảnh trực tuyến từ ${studioName} · Mời bạn xem và chọn những khoảnh khắc yêu thích.`;

    const ogImagePath = `/og/${album.share_key}${cleanPasscode ? '-p' : ''}.jpg`;
    const ogImageUrl = new URL(ogImagePath, url.origin).toString();

    // Pre-warm the OG image in Edge Cache so Zalo/Facebook receives an instant HIT with Content-Length
    if (typeof waitUntil === 'function') {
        waitUntil(
            serveOgImageByKey({
                request: new Request(ogImageUrl, { method: 'GET' }),
                env,
                waitUntil,
                shareKey: album.share_key,
                isProtected: Boolean(cleanPasscode),
                cacheUrl: ogImageUrl
            }).catch(() => {})
        );
    }

    const safeCanonical = canonicalUrl || url.toString();
    const escTitle = escapeHtml(fullTitle);
    const escStudio = escapeHtml(studioName);
    const escDesc = escapeHtml(description);
    const escUrl = escapeHtml(safeCanonical);
    const escImg = escapeHtml(ogImageUrl);

    if (isSocialPreviewBot(request)) {
        const botHtml = buildLightweightBotHtml({ escTitle, escStudio, escDesc, escUrl, escImg });
        const botBytes = new TextEncoder().encode(botHtml);
        return new Response(request.method === 'HEAD' ? null : botBytes, {
            status: 200,
            headers: {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Length': String(botBytes.byteLength),
                'Cache-Control': 'public, max-age=300, s-maxage=600',
                'Vary': 'User-Agent'
            }
        });
    }

    const bootstrapPayload = {
        f: String(album.folder_id),
        n: albumName,
        a: Number(album.allow_save) === 1,
        p: String(album.share_key),
        o: studioName,
        ph: String(owner?.phone || '').trim(),
        ss: String(owner?.slug || '').trim(),
        l: String(owner?.logo || '').trim(),
        ch: cleanPasscode
    };

    const metaBlock = [
        `<title>${escTitle}</title>`,
        `<link rel="canonical" href="${escUrl}">`,
        `<meta itemprop="name" content="${escTitle}">`,
        `<meta itemprop="description" content="${escDesc}">`,
        `<meta itemprop="image" content="${escImg}">`,
        `<meta property="og:type" content="website">`,
        `<meta property="og:locale" content="vi_VN">`,
        `<meta property="og:site_name" content="${escStudio}">`,
        `<meta property="og:url" content="${escUrl}">`,
        `<meta property="og:title" content="${escTitle}">`,
        `<meta property="og:description" content="${escDesc}">`,
        `<meta property="og:image" content="${escImg}">`,
        `<meta property="og:image:secure_url" content="${escImg}">`,
        `<meta property="og:image:type" content="image/jpeg">`,
        `<meta property="og:image:width" content="1200">`,
        `<meta property="og:image:height" content="630">`,
        `<meta property="og:image:alt" content="${escTitle}">`,
        `<meta name="twitter:card" content="summary_large_image">`,
        `<meta name="twitter:title" content="${escTitle}">`,
        `<meta name="twitter:description" content="${escDesc}">`,
        `<meta name="twitter:image" content="${escImg}">`,
        `<script>window.__SHARED_ALBUM_BOOTSTRAP__ = ${safeJsonForScript(bootstrapPayload)};</script>`
    ].join('\n    ');

    html = html
        .replace(/<title>[\s\S]*?<\/title>/i, () => metaBlock)
        .replace(/<meta\s+name="description"[^>]*>/i, () => `<meta name="description" content="${escDesc}">`);

    const headers = {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=60, s-maxage=120',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'X-Frame-Options': 'SAMEORIGIN',
        'X-Content-Type-Options': 'nosniff'
    };

    return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
}
