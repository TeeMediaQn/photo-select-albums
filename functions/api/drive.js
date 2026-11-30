// Cloudflare Pages Function: /api/drive
// Fetches public Google Drive folder metadata and file lists without requiring a client-side API key.

function decodeHtmlEntities(str) {
    return String(str || '')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function guessMimeType(name, isFolder) {
    if (isFolder) return 'application/vnd.google-apps.folder';
    const lower = String(name || '').toLowerCase();
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.heic') || lower.endsWith('.heif')) return 'image/heic';
    if (lower.endsWith('.bmp')) return 'image/bmp';
    if (lower.endsWith('.tif') || lower.endsWith('.tiff')) return 'image/tiff';
    return 'image/jpeg';
}

function parseEmbeddedFolderHtml(html) {
    const files = [];
    const seen = new Set();
    // Match each entry block in Google Drive's embeddedfolderview
    const entryRegex = /id="entry-([a-zA-Z0-9_-]{10,})"([\s\S]*?)(?=id="entry-[a-zA-Z0-9_-]{10,}"|<\/body>|$)/gi;
    let match;
    while ((match = entryRegex.exec(html)) !== null) {
        const id = match[1];
        if (!id || seen.has(id)) continue;
        const block = match[2] || '';
        const titleMatch = block.match(/class="flip-entry-title"[^>]*>([\s\S]*?)<\/div>/i);
        if (!titleMatch) continue;
        const rawTitle = titleMatch[1].replace(/<[^>]*>/g, '').trim();
        const name = decodeHtmlEntities(rawTitle);
        if (!name) continue;
        const isFolder = /drive\/folders\/|folderview/i.test(block);
        seen.add(id);
        files.push({
            id,
            name,
            mimeType: guessMimeType(name, isFolder)
        });
    }
    return files;
}

import { extractSessionToken, getJwtSecret, verifyJwt } from './_security.js';

function isTrustedDriveCaller(request) {
    const fetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
    if (fetchSite === 'same-origin') return true;
    const ref = request.headers.get('Referer') || request.headers.get('Origin') || '';
    if (!ref) return false;
    try {
        const host = new URL(ref).hostname.toLowerCase();
        return host === 'picflowpro.pages.dev' || host.endsWith('.picflowpro.pages.dev') || host === 'localhost' || host === '127.0.0.1';
    } catch {
        return false;
    }
}

export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const mode = (url.searchParams.get('mode') || 'list').trim().toLowerCase();
    const folderId = (url.searchParams.get('folder_id') || '').trim();
    const pageToken = (url.searchParams.get('page_token') || '').trim();

    const json = (data, status = 200) => new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'private, max-age=60'
        }
    });

    let hasSession = false;
    try {
        const token = extractSessionToken(request);
        if (token) {
            const claims = await verifyJwt(token, getJwtSecret(env));
            if (claims) hasSession = true;
        }
    } catch {}

    if (!hasSession && !isTrustedDriveCaller(request)) {
        return json({ error: { message: 'Yêu cầu xác thực hoặc truy cập từ trang PicflowPro.' } }, 401);
    }

    if (!folderId || !/^[a-zA-Z0-9_-]{5,}$/.test(folderId)) {
        return json({ error: { message: 'Folder ID không hợp lệ.' } }, 400);
    }

    const apiKey = (env && env.GOOGLE_API_KEY) ? String(env.GOOGLE_API_KEY).trim() : '';

    if (mode === 'meta') {
        if (apiKey) {
            try {
                const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(apiKey)}`);
                if (res.ok) {
                    const data = await res.json();
                    if (data && data.name) return json(data);
                }
            } catch {}
        }
        try {
            const res = await fetch(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                    'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'
                }
            });
            if (res.ok) {
                const html = await res.text();
                const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
                if (titleMatch) {
                    const cleanTitle = decodeHtmlEntities(titleMatch[1]).replace(/\s*[-–]\s*Google Drive\s*$/i, '').trim();
                    if (cleanTitle && !/^Error\s+\d+/i.test(cleanTitle)) {
                        return json({ id: folderId, name: cleanTitle });
                    }
                }
            }
        } catch {}
        return json({ error: { message: 'Không thể truy cập thư mục Google Drive.' } }, 400);
    }

    if (mode === 'list') {
        if (apiKey) {
            try {
                const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
                const pt = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
                const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,size,createdTime,modifiedTime,thumbnailLink,hasThumbnail,webContentLink)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true${pt}&key=${encodeURIComponent(apiKey)}`);
                if (res.ok) {
                    const data = await res.json();
                    if (data && Array.isArray(data.files)) return json(data);
                }
            } catch {}
        }
        try {
            const res = await fetch(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#grid`, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                    'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'
                }
            });
            if (!res.ok) {
                return json({ error: { message: `Google Drive trả về mã lỗi ${res.status}. Hãy đảm bảo thư mục đã bật quyền "Bất kỳ ai có đường liên kết đều có thể xem".` } }, 400);
            }
            const html = await res.text();
            const files = parseEmbeddedFolderHtml(html);
            return json({ files, nextPageToken: '' });
        } catch (err) {
            return json({ error: { message: err?.message || 'Không thể tải danh sách ảnh từ Google Drive.' } }, 500);
        }
    }

    return json({ error: { message: 'Mode không hợp lệ.' } }, 400);
}
