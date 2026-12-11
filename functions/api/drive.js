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

import { extractSessionToken, getJwtSecret, verifyAccountSession } from './_security.js';

function isAllowedDriveHost(host, reqHost = '') {
    const clean = String(host || '').toLowerCase();
    if (!clean) return false;
    return clean === String(reqHost || '').toLowerCase()
        || clean === 'picflowpro.pages.dev'
        || clean.endsWith('.picflowpro.pages.dev')
        || clean === 'localhost'
        || clean === '127.0.0.1';
}

function isTrustedDriveCaller(request) {
    const fetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
    if (fetchSite === 'same-origin') return true;
    const ref = request.headers.get('Referer') || request.headers.get('Origin') || '';
    if (!ref) return false;
    try {
        const refHost = new URL(ref).hostname.toLowerCase();
        const reqHost = new URL(request.url).hostname.toLowerCase();
        return isAllowedDriveHost(refHost, reqHost);
    } catch {
        return false;
    }
}

function isExplicitCrossSiteRequest(request) {
    const fetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
    if (fetchSite === 'cross-site') return true;
    let reqHost = '';
    try { reqHost = new URL(request.url).hostname.toLowerCase(); } catch {}
    for (const headerName of ['Origin', 'Referer']) {
        const val = request.headers.get(headerName) || '';
        if (!val) continue;
        try {
            const host = new URL(val).hostname.toLowerCase();
            if (!isAllowedDriveHost(host, reqHost)) return true;
        } catch {
            return true;
        }
    }
    return false;
}

function extensionFromMimeType(mimeType) {
    const lower = String(mimeType || '').split(';')[0].trim().toLowerCase();
    if (lower === 'image/png') return '.png';
    if (lower === 'image/webp') return '.webp';
    if (lower === 'image/gif') return '.gif';
    if (lower === 'image/heic' || lower === 'image/heif') return '.heic';
    if (lower === 'image/avif') return '.avif';
    if (lower === 'image/bmp') return '.bmp';
    if (lower === 'image/tiff') return '.tiff';
    return '.jpg';
}

const KNOWN_IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?)$/i;

function sanitizeDownloadFilename(rawName, fileId, mimeType = '') {
    let cleaned = String(rawName || '')
        .replace(/[\r\n\u0000-\u001F]/g, '')
        .replace(/[<>:"/\\|?*]+/g, '_')
        .trim()
        .replace(/^\.+/, '');
    if (!cleaned) {
        cleaned = `anh-${String(fileId || 'photo').slice(0, 10)}`;
    }
    const expectedExt = extensionFromMimeType(mimeType);
    if (!KNOWN_IMAGE_EXT_RE.test(cleaned)) {
        cleaned += expectedExt;
    } else if (mimeType) {
        // Đảm bảo đuôi file khớp đúng định dạng ảnh thật (vd: ảnh JPEG không mang đuôi .png/.webp gây lỗi mở trên điện thoại)
        const currentExt = (cleaned.match(KNOWN_IMAGE_EXT_RE)?.[0] || '').toLowerCase();
        const isJpegExt = currentExt === '.jpg' || currentExt === '.jpeg';
        const isJpegMime = expectedExt === '.jpg';
        if (!(isJpegExt && isJpegMime) && currentExt !== expectedExt) {
            cleaned = cleaned.replace(KNOWN_IMAGE_EXT_RE, expectedExt);
        }
    }
    if (cleaned.length > 160) {
        const dotIdx = cleaned.lastIndexOf('.');
        const ext = dotIdx > 0 ? cleaned.slice(dotIdx) : '';
        cleaned = cleaned.slice(0, 160 - ext.length) + ext;
    }
    return cleaned;
}

function detectImageMimeFromBytes(bytes) {
    if (!bytes || bytes.length < 4) return '';
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (bytes.length >= 8
        && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
        && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
        return 'image/png';
    }
    // GIF: GIF8
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image/gif';
    // WEBP: RIFF....WEBP
    if (bytes.length >= 12
        && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
        && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
        return 'image/webp';
    }
    // BMP: BM
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
    // TIFF: II*\0 or MM\0*
    if ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00)
        || (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)) {
        return 'image/tiff';
    }
    // HEIC / HEIF / AVIF: ....ftyp
    if (bytes.length >= 12
        && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
        const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
        if (brand === 'avif' || brand === 'avis') return 'image/avif';
        if (brand.startsWith('hei') || brand.startsWith('hev') || brand === 'mif1' || brand === 'msf1') return 'image/heic';
    }
    return '';
}

function concatUint8Arrays(chunks) {
    const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out;
}

function buildDirectImageResponse(upstreamRes, rawFilename, fileId, detectedMime, inline = false) {
    const filename = sanitizeDownloadFilename(rawFilename, fileId, detectedMime);
    const headers = new Headers({
        'Content-Type': detectedMime,
        'Content-Disposition': buildContentDisposition(filename, inline),
        'Cache-Control': 'private, max-age=60',
        'X-Content-Type-Options': 'nosniff'
    });
    const contentLength = upstreamRes.headers.get('content-length');
    if (contentLength && /^\d+$/.test(contentLength)) {
        headers.set('Content-Length', contentLength);
    }
    // Pass-through native body trực tiếp (0ms JS CPU trên Cloudflare Workers — không bao giờ cắt cụt ảnh gốc dung lượng lớn)
    return new Response(upstreamRes.body, { status: 200, headers });
}

async function validateAndStreamImageResponse(upstreamRes, rawFilename, fileId, inline = false, waitUntil = null) {
    if (!upstreamRes || !upstreamRes.ok || isHtmlResponse(upstreamRes) || !upstreamRes.body) {
        return null;
    }

    // 1. Fast-path native zero-copy: khi Google Drive đã trả đúng Content-Type image/* (JPEG/PNG/WebP/HEIC...)
    // KHÔNG bọc qua JS ReadableStream.pull() vì ảnh cưới gốc 10–30MB sẽ vượt giới hạn 10ms CPU của Cloudflare Workers và bị xám nửa dưới!
    const upstreamType = (upstreamRes.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (upstreamType.startsWith('image/')) {
        return buildDirectImageResponse(upstreamRes, rawFilename, fileId, upstreamType, inline);
    }

    // 2. Chỉ kiểm tra 16 magic bytes đầu khi upstream trả về Content-Type mơ hồ (vd: application/octet-stream)
    // Sau đó giải phóng lock và dùng TransformStream + pipeTo() native thay vì vòng lặp JS pull()!
    const reader = upstreamRes.body.getReader();
    const initialChunks = [];
    let bufferedBytes = 0;
    let streamDone = false;
    try {
        while (bufferedBytes < 16) {
            const { done, value } = await reader.read();
            if (done) {
                streamDone = true;
                break;
            }
            if (value && value.byteLength > 0) {
                initialChunks.push(value);
                bufferedBytes += value.byteLength;
            }
        }
    } catch {
        try { await reader.cancel(); } catch {}
        return null;
    }

    if (bufferedBytes < 4) {
        try { await reader.cancel(); } catch {}
        return null;
    }

    const head = concatUint8Arrays(initialChunks);
    const detectedMime = detectImageMimeFromBytes(head);
    if (!detectedMime) {
        // Không phải file ảnh thật (vd: trang HTML, JSON lỗi, text cảnh báo) -> hủy stream để fallback tầng kế tiếp
        try { await reader.cancel(); } catch {}
        return null;
    }

    const filename = sanitizeDownloadFilename(rawFilename, fileId, detectedMime);
    const headers = new Headers({
        'Content-Type': detectedMime,
        'Content-Disposition': buildContentDisposition(filename, inline),
        'Cache-Control': 'private, max-age=60',
        'X-Content-Type-Options': 'nosniff'
    });
    const contentLength = upstreamRes.headers.get('content-length');
    if (contentLength && /^\d+$/.test(contentLength)) {
        headers.set('Content-Length', contentLength);
    }

    if (streamDone) {
        reader.releaseLock();
        return new Response(head, { status: 200, headers });
    }

    reader.releaseLock();
    const { readable, writable } = new TransformStream();
    const pipeTask = (async () => {
        const writer = writable.getWriter();
        try {
            await writer.write(head);
        } finally {
            writer.releaseLock();
        }
        await upstreamRes.body.pipeTo(writable);
    })().catch(() => {
        try { writable.abort(); } catch {}
    });

    if (typeof waitUntil === 'function') {
        waitUntil(pipeTask);
    }

    return new Response(readable, { status: 200, headers });
}

function buildContentDisposition(filename, inline = false) {
    const asciiFallback = String(filename || 'photo.jpg')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7E]/g, '_')
        .replace(/["\\;]/g, '_')
        .trim() || 'photo.jpg';
    const utf8Encoded = encodeURIComponent(filename).replace(/['()*]/g, ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
    const dispositionType = inline ? 'inline' : 'attachment';
    return `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

function isHtmlResponse(res) {
    const ct = (res?.headers?.get('content-type') || '').toLowerCase();
    return ct.includes('text/html') || ct.includes('application/xhtml');
}

function extractDriveConfirmParams(html) {
    const confirmMatch = html.match(/name=["']confirm["'][^>]*value=["']([^"']+)["']/i)
        || html.match(/[?&]confirm=([0-9A-Za-z_-]+)/i);
    const uuidMatch = html.match(/name=["']uuid["'][^>]*value=["']([^"']+)["']/i)
        || html.match(/[?&]uuid=([0-9A-Za-z_-]+)/i);
    return {
        confirm: confirmMatch ? confirmMatch[1] : '',
        uuid: uuidMatch ? uuidMatch[1] : ''
    };
}

function buildDownloadBinaryResponse(upstreamRes, rawFilename, fileId, inline = false) {
    const upstreamType = (upstreamRes.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const filename = sanitizeDownloadFilename(rawFilename, fileId, upstreamType);
    const resolvedType = (upstreamType && upstreamType !== 'application/octet-stream' && upstreamType !== 'text/plain')
        ? upstreamType
        : guessMimeType(filename, false);

    const headers = new Headers({
        'Content-Type': resolvedType,
        'Content-Disposition': buildContentDisposition(filename, inline),
        'Cache-Control': 'private, max-age=60',
        'X-Content-Type-Options': 'nosniff'
    });
    const contentLength = upstreamRes.headers.get('content-length');
    if (contentLength && /^\d+$/.test(contentLength)) {
        headers.set('Content-Length', contentLength);
    }
    return new Response(upstreamRes.body, { status: 200, headers });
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
            'Cache-Control': 'no-store'
        }
    });

    const driveError = (code, message, status = 400) => json({ error: { code, status, message } }, status);

    const classifyEmbeddedResponse = (res, html = '') => {
        const finalUrl = String(res?.url || '');
        if (res?.status === 404 || /Error\s+404|404\.\s*That.?s an error/i.test(html)) {
            return {
                code: 'DRIVE_NOT_FOUND',
                status: 404,
                message: 'Thư mục Google Drive đã bị xóa hoặc không còn tồn tại.'
            };
        }
        if (
            res?.status === 401 ||
            res?.status === 403 ||
            /accounts\.google\.com|ServiceLogin/i.test(finalUrl) ||
            /You need access|Request access|Sign in to continue|Bạn cần có quyền truy cập/i.test(html)
        ) {
            return {
                code: 'DRIVE_FORBIDDEN',
                status: 403,
                message: 'Thư mục Google Drive đang ở chế độ riêng tư hoặc đã bị thu hồi quyền chia sẻ.'
            };
        }
        return {
            code: 'DRIVE_ERROR',
            status: res?.status >= 400 ? res.status : 400,
            message: `Google Drive trả về mã lỗi ${res?.status || 400}. Hãy đảm bảo thư mục vẫn tồn tại và bật quyền "Bất kỳ ai có đường liên kết đều có thể xem".`
        };
    };

    let hasSession = false;
    try {
        const token = extractSessionToken(request);
        if (token) {
            const claims = await verifyAccountSession(token, env);
            if (claims) hasSession = true;
        }
    } catch {}

    const apiKey = (env && env.GOOGLE_API_KEY) ? String(env.GOOGLE_API_KEY).trim() : '';

    if (mode === 'download') {
        // Chỉ chặn request cross-site từ tên miền ngoài; cho phép trình quản lý tải xuống gốc của iOS/Android
        // (vốn thường lược bỏ Referer/Sec-Fetch-Site khi tải file attachment).
        if (!hasSession && isExplicitCrossSiteRequest(request)) {
            return json({ error: { message: 'Yêu cầu xác thực hoặc truy cập từ trang PicflowPro.' } }, 401);
        }

        const fileId = (url.searchParams.get('file_id') || '').trim();
        const rawFilename = (url.searchParams.get('filename') || '').trim();
        const inlineMode = url.searchParams.get('inline') === '1';
        const isNavigationRequest = (request.headers.get('Sec-Fetch-Mode') || '').toLowerCase() === 'navigate'
            || (request.headers.get('Accept') || '').toLowerCase().includes('text/html');

        const downloadError = (code, message, status = 400) => {
            if (isNavigationRequest) {
                const escaped = String(message || 'Không thể tải ảnh.').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
                return new Response(
                    `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Không thể tải ảnh</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#161310;color:#f5f0e6;display:grid;place-items:center;min-height:100dvh;margin:0;padding:1.5rem;text-align:center}.card{max-width:420px;background:#221e1a;border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:1.5rem}h2{margin:0 0 .6rem;font-size:1.15rem}p{margin:0 0 1.2rem;color:#c7bfb3;line-height:1.55}button{background:#d4af37;color:#161310;border:0;border-radius:999px;padding:.65rem 1.4rem;font-weight:700;font-size:.95rem;cursor:pointer}</style></head><body><div class="card"><h2>Không thể tải ảnh gốc</h2><p>${escaped}</p><button type="button" onclick="history.back()">Quay lại album</button></div></body></html>`,
                    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
                );
            }
            return driveError(code, message, status);
        };

        if (!fileId || !/^[a-zA-Z0-9_-]{5,128}$/.test(fileId)) {
            return downloadError('INVALID_FILE_ID', 'File ID không hợp lệ.', 400);
        }

        const driveHeaders = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': '*/*',
            'Accept-Encoding': 'identity'
        };
        const waitUntil = typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : null;
        let lastStatus = 0;

        // 1. Google Drive API v3 (ảnh gốc nguyên bản) nếu có GOOGLE_API_KEY
        if (apiKey) {
            try {
                const res = await fetch(
                    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(apiKey)}`,
                    { headers: driveHeaders, redirect: 'follow' }
                );
                const validRes = await validateAndStreamImageResponse(res, rawFilename, fileId, inlineMode, waitUntil);
                if (validRes) return validRes;
                lastStatus = res.status;
                if (res.status === 404) {
                    return downloadError('DRIVE_NOT_FOUND', 'Ảnh trên Google Drive đã bị xóa hoặc không còn tồn tại.', 404);
                }
            } catch {}
        }

        // 2. Public direct download host của Google Drive (không cần API key)
        try {
            const directUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
            const res = await fetch(directUrl, { headers: driveHeaders, redirect: 'follow' });
            if (res.ok && !isHtmlResponse(res)) {
                const validRes = await validateAndStreamImageResponse(res, rawFilename, fileId, inlineMode, waitUntil);
                if (validRes) return validRes;
            } else if (res.ok && isHtmlResponse(res)) {
                const html = await res.text().catch(() => '');
                if (/accounts\.google\.com|ServiceLogin/i.test(res.url || '') || /You need access|Request access|Sign in to continue|Bạn cần có quyền truy cập/i.test(html)) {
                    lastStatus = 403;
                } else {
                    const { confirm, uuid } = extractDriveConfirmParams(html);
                    if (confirm || uuid) {
                        const confirmParams = new URLSearchParams({ id: fileId, export: 'download', confirm: confirm || 't' });
                        if (uuid) confirmParams.set('uuid', uuid);
                        const retryRes = await fetch(
                            `https://drive.usercontent.google.com/download?${confirmParams.toString()}`,
                            { headers: driveHeaders, redirect: 'follow' }
                        );
                        const validRetry = await validateAndStreamImageResponse(retryRes, rawFilename, fileId, inlineMode, waitUntil);
                        if (validRetry) return validRetry;
                        lastStatus = retryRes.status || lastStatus;
                    }
                }
            } else {
                lastStatus = res.status || lastStatus;
            }
        } catch {}

        // 3. Fallback uc?export=download (đề phòng drive.usercontent.google.com chặn tạm)
        try {
            const ucRes = await fetch(
                `https://drive.google.com/uc?export=download&confirm=t&id=${encodeURIComponent(fileId)}`,
                { headers: driveHeaders, redirect: 'follow' }
            );
            const validUc = await validateAndStreamImageResponse(ucRes, rawFilename, fileId, inlineMode, waitUntil);
            if (validUc) return validUc;
            if (!lastStatus) lastStatus = ucRes.status;
        } catch {}

        // 4. Fallback CDN ảnh gốc full-res (=s0) của Google
        try {
            const lh3Res = await fetch(
                `https://lh3.googleusercontent.com/d/${encodeURIComponent(fileId)}=s0`,
                { headers: driveHeaders, redirect: 'follow' }
            );
            const validLh3 = await validateAndStreamImageResponse(lh3Res, rawFilename, fileId, inlineMode, waitUntil);
            if (validLh3) return validLh3;
            if (!lastStatus) lastStatus = lh3Res.status;
        } catch {}

        if (lastStatus === 404) {
            return downloadError('DRIVE_NOT_FOUND', 'Ảnh trên Google Drive đã bị xóa hoặc không còn tồn tại.', 404);
        }
        if (lastStatus === 401 || lastStatus === 403) {
            return downloadError('DRIVE_FORBIDDEN', 'Ảnh trên Google Drive đang ở chế độ riêng tư hoặc đã bị thu hồi quyền chia sẻ.', 403);
        }
        return downloadError('DRIVE_DOWNLOAD_FAILED', 'Không thể tải ảnh gốc từ Google Drive. Vui lòng thử lại sau.', lastStatus >= 400 ? lastStatus : 502);
    }

    if (!hasSession && !isTrustedDriveCaller(request)) {
        return json({ error: { message: 'Yêu cầu xác thực hoặc truy cập từ trang PicflowPro.' } }, 401);
    }

    if (!folderId || !/^[a-zA-Z0-9_-]{5,}$/.test(folderId)) {
        return json({ error: { message: 'Folder ID không hợp lệ.' } }, 400);
    }

    if (mode === 'meta') {
        if (apiKey) {
            try {
                const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name,trashed&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(apiKey)}`);
                if (res.ok) {
                    const data = await res.json();
                    if (data && data.trashed) {
                        return driveError('DRIVE_NOT_FOUND', 'Thư mục Google Drive đã bị xóa hoặc đang nằm trong thùng rác.', 404);
                    }
                    if (data && data.name) return json({ id: data.id || folderId, name: data.name });
                } else if (res.status === 404) {
                    return driveError('DRIVE_NOT_FOUND', 'Thư mục Google Drive đã bị xóa hoặc không còn tồn tại.', 404);
                } else if (res.status === 401 || res.status === 403) {
                    return driveError('DRIVE_FORBIDDEN', 'Thư mục Google Drive đang ở chế độ riêng tư hoặc không có quyền truy cập.', 403);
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
            const html = await res.text().catch(() => '');
            if (res.ok && !/accounts\.google\.com|ServiceLogin/i.test(res.url || '')) {
                const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
                if (titleMatch) {
                    const cleanTitle = decodeHtmlEntities(titleMatch[1]).replace(/\s*[-–]\s*Google Drive\s*$/i, '').trim();
                    if (cleanTitle && !/^Error\s+\d+/i.test(cleanTitle)) {
                        return json({ id: folderId, name: cleanTitle });
                    }
                }
            }
            const classified = classifyEmbeddedResponse(res, html);
            return driveError(classified.code, classified.message, classified.status);
        } catch (err) {
            return driveError('DRIVE_ERROR', err?.message || 'Không thể truy cập thư mục Google Drive.', 500);
        }
    }

    if (mode === 'list') {
        if (apiKey) {
            try {
                const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
                const pt = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
                const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,size,createdTime,modifiedTime,thumbnailLink,hasThumbnail,webContentLink)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true${pt}&key=${encodeURIComponent(apiKey)}`);
                if (res.ok) {
                    const data = await res.json();
                    if (data && Array.isArray(data.files)) {
                        if (data.files.length === 0 && !pageToken) {
                            // Kiểm tra xem thư mục gốc có bị xóa / cho vào thùng rác hay không
                            try {
                                const metaRes = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,trashed&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(apiKey)}`);
                                if (metaRes.status === 404) {
                                    return driveError('DRIVE_NOT_FOUND', 'Thư mục Google Drive đã bị xóa hoặc không còn tồn tại.', 404);
                                }
                                if (metaRes.ok) {
                                    const metaData = await metaRes.json().catch(() => null);
                                    if (metaData && metaData.trashed) {
                                        return driveError('DRIVE_NOT_FOUND', 'Thư mục Google Drive đã bị xóa hoặc đang nằm trong thùng rác.', 404);
                                    }
                                }
                            } catch {}
                        }
                        return json(data);
                    }
                } else if (res.status === 404) {
                    return driveError('DRIVE_NOT_FOUND', 'Thư mục Google Drive đã bị xóa hoặc không còn tồn tại.', 404);
                } else if (res.status === 401 || res.status === 403) {
                    return driveError('DRIVE_FORBIDDEN', 'Thư mục Google Drive đang ở chế độ riêng tư hoặc không có quyền truy cập.', 403);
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
            const html = await res.text().catch(() => '');
            if (!res.ok || /accounts\.google\.com|ServiceLogin/i.test(res.url || '') || /Error\s+404|404\.\s*That.?s an error|You need access|Request access/i.test(html)) {
                const classified = classifyEmbeddedResponse(res, html);
                return driveError(classified.code, classified.message, classified.status);
            }
            const files = parseEmbeddedFolderHtml(html);
            return json({ files, nextPageToken: '' });
        } catch (err) {
            return driveError('DRIVE_ERROR', err?.message || 'Không thể tải danh sách ảnh từ Google Drive.', 500);
        }
    }

    return driveError('INVALID_MODE', 'Mode không hợp lệ.', 400);
}
