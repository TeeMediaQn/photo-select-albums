/**
 * TEEMEDIA API Layer
 * - Luôn ưu tiên kết nối Backend thật (`photowedding/app.php` PHP+SQLite hoặc Server cục bộ) với session HttpOnly & CSRF token.
 * - KHÔNG lưu thông tin đăng nhập, mật khẩu hoặc phân quyền bảo mật trong LocalStorage.
 * - Không lưu API Key bí mật trong mã nguồn Frontend công khai.
 * - Ở chế độ tĩnh (GitHub Pages không có Backend), chỉ hỗ trợ Portfolio công khai và xem link chia sẻ công khai (?share=v1...).
 */
(function initApiModule(global) {
    const CONFIG = {
        mode: 'auto', // 'auto' | 'remote' | 'mock'
        endpoint: 'photowedding/app.php'
    };

    const CLOUD_CONFIG_KEY = 'photoSelectCloudConfig_v1';
    const PUBLIC_PORTFOLIO_PREVIEW_KEY = 'teemediaPublicPortfolioDraft_v1';
    const nativeFetch = global.fetch.bind(global);

    let backendProbePromise = null;
    let resolvedMockMode = CONFIG.mode === 'mock' || global.location.protocol === 'file:';
    let memoryCsrfToken = '';

    function getAppBasePrefix() {
        const path = String(global.location.pathname || '').toLowerCase();
        if (path.includes('/admin/')) return '../';
        return '';
    }

    function getEndpointUrl() {
        const customBase = String(global.__TEEMEDIA_API_BASE__ || '').trim().replace(/\/+$/, '');
        if (customBase) return `${customBase}/${CONFIG.endpoint}`;
        return `${getAppBasePrefix()}${CONFIG.endpoint}`;
    }

    function getCloudConfig() {
        try {
            const stored = JSON.parse(localStorage.getItem(CLOUD_CONFIG_KEY) || '{}');
            return {
                googleApiKey: String(stored.googleApiKey || '').trim(),
                firebaseDbUrl: String(stored.firebaseDbUrl || '').trim().replace(/\/+$/, '')
            };
        } catch {
            return { googleApiKey: '', firebaseDbUrl: '' };
        }
    }

    function saveCloudConfig(cfg) {
        const clean = {
            googleApiKey: String(cfg?.googleApiKey || '').trim(),
            firebaseDbUrl: String(cfg?.firebaseDbUrl || '').trim().replace(/\/+$/, '')
        };
        localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(clean));
        return clean;
    }

    function encodeBase64Url(obj) {
        const json = JSON.stringify(obj);
        const bytes = new TextEncoder().encode(json);
        let binary = '';
        bytes.forEach(b => { binary += String.fromCharCode(b); });
        return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function decodeBase64Url(token) {
        try {
            const raw = String(token || '').replace(/^v1\./, '');
            const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((raw.length + 3) % 4);
            const binary = atob(padded);
            const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
            return JSON.parse(new TextDecoder().decode(bytes));
        } catch {
            return null;
        }
    }

    async function sha256Hex(text) {
        const data = new TextEncoder().encode(String(text || ''));
        if (global.crypto?.subtle) {
            const hashBuffer = await global.crypto.subtle.digest('SHA-256', data);
            return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
        }
        let h = 2166136261;
        for (let i = 0; i < data.length; i += 1) {
            h ^= data[i];
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(16);
    }

    function getActiveCloudUrl() {
        const params = new URLSearchParams(global.location.search);
        const shareRaw = params.get('share') || '';
        if (shareRaw.startsWith('v1.')) {
            const decoded = decodeBase64Url(shareRaw);
            if (decoded?.c) return String(decoded.c).replace(/\/+$/, '');
        }
        return getCloudConfig().firebaseDbUrl || '';
    }

    function getActiveDriveApiKey() {
        const params = new URLSearchParams(global.location.search);
        const shareRaw = params.get('share') || '';
        if (shareRaw.startsWith('v1.')) {
            const decoded = decodeBase64Url(shareRaw);
            if (decoded?.k) return String(decoded.k);
        }
        return getCloudConfig().googleApiKey || '';
    }

    function enrichDriveFileUrls(file) {
        if (!file || file.mimeType === 'application/vnd.google-apps.folder') return file;
        const id = String(file.id || '');
        if (!id || (typeof file.thumbnailUrl === 'string' && file.thumbnailUrl.startsWith('data:'))) return file;
        const resizedThumb = file.thumbnailLink ? String(file.thumbnailLink).replace(/=[sw]\d+.*$/, '=w640') : '';
        const resizedFull = file.thumbnailLink ? String(file.thumbnailLink).replace(/=[sw]\d+.*$/, '=w2048') : '';
        return {
            ...file,
            size: Number(file.size || 0),
            webContentLink: file.webContentLink || `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`,
            thumbnailUrl: resizedThumb || `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=w640`,
            fullUrl: resizedFull || `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=w2048`
        };
    }

    function getDriveOriginalDownloadUrl(fileOrId) {
        const isObj = fileOrId && typeof fileOrId === 'object';
        const file = isObj ? fileOrId : { id: fileOrId };
        if (file.webContentLink) return String(file.webContentLink);
        const id = String(file.id || '');
        return id ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}` : '';
    }

    function getDriveImageCandidates(fileOrId, size = 'thumb') {
        const isObj = fileOrId && typeof fileOrId === 'object';
        const file = isObj ? fileOrId : { id: fileOrId };
        const directUrl = size === 'full' ? (file.fullUrl || file.url) : (file.thumbnailUrl || file.url);
        if (typeof directUrl === 'string' && (directUrl.startsWith('data:') || directUrl.includes('media_photo='))) {
            const resolved = directUrl.startsWith('photowedding/') ? `${getAppBasePrefix()}${directUrl}` : directUrl;
            return [resolved];
        }
        const id = String(file.id || '');
        if (!id) return directUrl ? [directUrl] : [];
        const widthToken = size === 'full' ? 'w2048' : 'w640';
        const candidates = [];
        if (file.thumbnailLink) {
            candidates.push(String(file.thumbnailLink).replace(/=[sw]\d+.*$/, `=${widthToken}`));
            candidates.push(String(file.thumbnailLink));
        }
        if (directUrl && !directUrl.includes('drive.google.com/thumbnail')) candidates.push(directUrl);
        candidates.push(`https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=${widthToken}`);
        candidates.push(`https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=${widthToken}`);
        candidates.push(`https://drive.google.com/uc?export=view&id=${encodeURIComponent(id)}`);
        return [...new Set(candidates.filter(Boolean))];
    }

    let driveImageBindSeq = 0;
    function bindDriveImage(imgEl, fileOrId, size = 'thumb', onFinalFail = null) {
        if (!imgEl) return;
        const token = String(++driveImageBindSeq);
        imgEl.dataset.driveBindToken = token;
        imgEl.referrerPolicy = 'no-referrer';
        const candidates = getDriveImageCandidates(fileOrId, size);
        if (!candidates.length) {
            onFinalFail?.();
            return;
        }
        let idx = 0;
        imgEl.onerror = () => {
            if (imgEl.dataset.driveBindToken !== token) return;
            idx += 1;
            if (idx < candidates.length) {
                imgEl.src = candidates[idx];
                return;
            }
            imgEl.onerror = null;
            onFinalFail?.();
        };
        imgEl.src = candidates[0];
    }

    function buildHeaders(extra = {}) {
        const headers = { ...extra };
        if (memoryCsrfToken) headers['X-CSRF-Token'] = memoryCsrfToken;
        return headers;
    }

    async function ensureBackendMode() {
        if (resolvedMockMode) return true;
        if (CONFIG.mode === 'mock') { resolvedMockMode = true; return true; }
        if (CONFIG.mode === 'remote') return false;
        if (!backendProbePromise) {
            backendProbePromise = nativeFetch(getEndpointUrl(), {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'session_state' })
            }).then(async res => {
                const ct = res.headers.get('content-type') || '';
                if (!res.ok || !ct.includes('application/json')) {
                    resolvedMockMode = true;
                    return true;
                }
                const probeJson = await res.clone().json().catch(() => null);
                if (probeJson?.csrf_token) memoryCsrfToken = String(probeJson.csrf_token);
                return false;
            }).catch(() => {
                resolvedMockMode = true;
                return true;
            });
        }
        return backendProbePromise;
    }

    // Fallback CHỈ dành cho Portfolio & Share link công khai trên GitHub Pages (TUYỆT ĐỐI KHÔNG giả lập auth/RBAC)
    async function handleStaticPublicFallback(payload) {
        const action = payload?.action;
        switch (action) {
            case 'session_state':
                return {
                    success: true,
                    user: null,
                    needs_setup: false,
                    backend_unavailable: true
                };

            case 'load_public_portfolio': {
                try {
                    const res = await nativeFetch(`${getAppBasePrefix()}photowedding/public-portfolio.json`, { cache: 'no-store' });
                    if (res.ok) {
                        const pub = await res.json();
                        return {
                            success: true,
                            curated: true,
                            studio: { name: 'TEEMEDIA', phone: '0386 038 930', email: '' },
                            ...pub
                        };
                    }
                } catch {}
                try {
                    const cached = JSON.parse(localStorage.getItem(PUBLIC_PORTFOLIO_PREVIEW_KEY) || 'null');
                    if (cached) return { success: true, curated: true, ...cached };
                } catch {}
                return {
                    success: true,
                    curated: true,
                    updated_at: null,
                    studio: { name: 'TEEMEDIA', phone: '0386 038 930', email: '' },
                    albums: [],
                    photos: []
                };
            }

            case 'resolve_share_slug': {
                const slug = String(payload?.slug || '').trim();
                return {
                    success: false,
                    backend_unavailable: true,
                    message: slug ? 'Link rút gọn cần chạy qua máy chủ Backend hoặc dùng link chia sẻ dạng ?share=v1....' : 'Không tìm thấy link chia sẻ.'
                };
            }

            case 'load_albums':
            case 'load_deleted_albums':
            case 'get_notifications':
                return { success: true, data: [], notifications: [], backend_unavailable: true };

            case 'load_all_comments':
            case 'load_comments':
                return { success: true, data: [] };

            case 'load_state':
                return { success: true, data: {} };

            default:
                return {
                    success: false,
                    backend_unavailable: true,
                    message: 'Tính năng đăng nhập, phân quyền và quản lý dữ liệu yêu cầu chạy trên máy chủ Backend (PHP Hosting / VPS hoặc Local Server).'
                };
        }
    }

    async function callJson(payload) {
        if (await ensureBackendMode()) {
            const fallback = await handleStaticPublicFallback(payload);
            return { ok: Boolean(fallback?.success), status: fallback?.backend_unavailable && fallback?.success === false ? 503 : 200, result: fallback };
        }
        const response = await nativeFetch(getEndpointUrl(), {
            method: 'POST',
            credentials: 'include',
            headers: buildHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(payload)
        });
        const ct = response.headers.get('content-type') || '';
        if (CONFIG.mode === 'auto' && !ct.includes('application/json')) {
            resolvedMockMode = true;
            const fallback = await handleStaticPublicFallback(payload);
            return { ok: Boolean(fallback?.success), status: 503, result: fallback };
        }
        const result = await response.json();
        if (result?.csrf_token) memoryCsrfToken = String(result.csrf_token);
        return { ok: response.ok, status: response.status, result };
    }

    async function uploadFiles(action, fields = {}, fileList = []) {
        if (await ensureBackendMode()) {
            return { ok: false, status: 503, result: { success: false, message: 'Upload ảnh yêu cầu kết nối Backend.' } };
        }
        const fd = new FormData();
        fd.append('action', action);
        if (memoryCsrfToken) fd.append('_csrf', memoryCsrfToken);
        Object.entries(fields || {}).forEach(([k, v]) => fd.append(k, String(v ?? '')));
        Array.from(fileList || []).forEach(file => fd.append('photos', file));
        const response = await nativeFetch(getEndpointUrl(), {
            method: 'POST',
            credentials: 'include',
            headers: buildHeaders(),
            body: fd
        });
        const result = await response.json().catch(() => ({ success: false, message: 'Phản hồi upload không hợp lệ.' }));
        return { ok: response.ok, status: response.status, result };
    }

    async function submitFormData(formData) {
        if (await ensureBackendMode()) {
            return { ok: false, text: 'Cần kết nối máy chủ Backend để thực hiện thao tác này.' };
        }
        if (memoryCsrfToken && !formData.has('_csrf')) {
            formData.append('_csrf', memoryCsrfToken);
        }
        const response = await nativeFetch(getEndpointUrl(), {
            method: 'POST',
            credentials: 'include',
            headers: buildHeaders(),
            body: formData
        });
        return { ok: response.ok, text: (await response.text()).trim() };
    }

    async function driveMeta(folderId) {
        if (await ensureBackendMode()) {
            const apiKey = getActiveDriveApiKey();
            if (apiKey) {
                const res = await nativeFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(apiKey)}`);
                if (res.ok) return { ok: true, result: await res.json() };
            }
            return { ok: true, result: { id: folderId, name: `Album Google Drive (${String(folderId || '').slice(0, 8)})` } };
        }
        const response = await nativeFetch(`${getEndpointUrl()}?drive_proxy=meta&folder_id=${encodeURIComponent(folderId)}`, { credentials: 'include' });
        return { ok: response.ok, result: await response.json() };
    }

    async function driveList(folderId, pageToken = '') {
        if (await ensureBackendMode()) {
            const apiKey = getActiveDriveApiKey();
            if (apiKey) {
                const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
                const pt = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
                const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,size,createdTime,modifiedTime,thumbnailLink,hasThumbnail,webContentLink)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true${pt}&key=${encodeURIComponent(apiKey)}`;
                const res = await nativeFetch(url);
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    return {
                        ok: true,
                        result: { ...data, files: Array.isArray(data.files) ? data.files.map(enrichDriveFileUrls) : [] }
                    };
                }
                return { ok: false, result: { error: { message: data?.error?.message || `Google Drive API lỗi (${res.status}).` } } };
            }
            return { ok: false, result: { error: { message: 'Vui lòng cấu hình Google Drive API Key trên máy chủ hoặc trình duyệt.' } } };
        }
        const tokenQuery = pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : '';
        const response = await nativeFetch(`${getEndpointUrl()}?drive_proxy=list&folder_id=${encodeURIComponent(folderId)}${tokenQuery}`, { credentials: 'include' });
        return { ok: response.ok, result: await response.json() };
    }

    async function driveDownloadBlob(fileId, signal) {
        if (await ensureBackendMode()) {
            const apiKey = getActiveDriveApiKey();
            const url = apiKey
                ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&key=${encodeURIComponent(apiKey)}`
                : `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1600`;
            const response = await nativeFetch(url, { signal });
            if (!response.ok) throw new Error(`Không thể tải ảnh từ Drive (${response.status}).`);
            const blob = await response.blob();
            if (!blob || (blob.type && /text\/html/i.test(blob.type))) throw new Error('Google Drive trả về trang xác nhận thay vì tệp ảnh.');
            return blob;
        }
        const response = await nativeFetch(`${getEndpointUrl()}?drive_proxy=download&file_id=${encodeURIComponent(fileId)}`, {
            cache: 'no-store',
            credentials: 'include',
            signal
        });
        if (!response.ok) throw new Error('Không thể tải ảnh.');
        return response.blob();
    }

    // Patch global.fetch:
    // 1. Khi chạy Backend thật: tự động điều hướng đường dẫn `photowedding/app.php` cho route lồng nhau (/admin/*) và gắn CSRF header + credentials.
    // 2. Khi chạy Static (GitHub Pages): trả 503 an toàn cho mọi endpoint quản trị, không giả lập auth bằng localStorage.
    global.fetch = async function patchedFetch(input, init = {}) {
        const urlStr = typeof input === 'string' ? input : (input?.url || '');
        if (!urlStr.includes('photowedding/app.php')) {
            return nativeFetch(input, init);
        }

        const isStatic = await ensureBackendMode();
        if (!isStatic) {
            const targetUrl = urlStr.startsWith('photowedding/')
                ? `${getAppBasePrefix()}${urlStr}`
                : urlStr;
            const nextInit = {
                ...init,
                credentials: init.credentials || 'include',
                headers: buildHeaders(
                    init.headers instanceof Headers
                        ? Object.fromEntries(init.headers.entries())
                        : (init.headers || {})
                )
            };
            const res = await nativeFetch(targetUrl, nextInit);
            if ((res.headers.get('content-type') || '').includes('application/json')) {
                const cloneData = await res.clone().json().catch(() => null);
                if (cloneData?.csrf_token) memoryCsrfToken = String(cloneData.csrf_token);
            }
            return res;
        }

        let bodyObj = {};
        if (typeof init?.body === 'string' && init.body.trim()) {
            try { bodyObj = JSON.parse(init.body); } catch {}
        }
        const fallback = await handleStaticPublicFallback(bodyObj);
        const status = fallback?.backend_unavailable && fallback?.success === false ? 503 : 200;
        return new Response(JSON.stringify(fallback), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    };

    global.PhotoSelectAPI = {
        CONFIG,
        isMockMode: () => resolvedMockMode,
        ensureBackendMode,
        getAppBasePrefix,
        getEndpointUrl,
        getCsrfToken: () => memoryCsrfToken,
        getCloudConfig,
        saveCloudConfig,
        getActiveCloudUrl,
        getActiveDriveApiKey,
        getDriveImageCandidates,
        getDriveOriginalDownloadUrl,
        bindDriveImage,
        encodeBase64Url,
        decodeBase64Url,
        sha256Hex,
        callJson,
        uploadFiles,
        submitFormData,
        driveMeta,
        driveList,
        driveDownloadBlob
    };
})(window);
