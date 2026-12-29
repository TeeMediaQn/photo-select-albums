/**
 * PicflowPro API Layer
 * - Tự động nhận diện Backend thật (`photowedding/app.php` trả JSON) hoặc Static Mode (Cloudflare Pages / GitHub Pages / file://).
 * - Trên Static Mode:
 *   + Link chia sẻ tự mang dữ liệu (`?share=v1.<base64url>`) để khách mở xem được ngay trên mọi thiết bị.
 *   + Hỗ trợ cấu hình Google Drive API Key và tự động fallback sang ảnh mẫu hoặc tải ảnh trực tiếp từ máy tính.
 */
(function initApiModule(global) {
    // Tự động làm sạch thương hiệu cũ TEEMEDIA / Picflowpro trong localStorage/sessionStorage của trình duyệt
    try {
        ['localStorage', 'sessionStorage'].forEach(storageType => {
            const store = global[storageType];
            if (!store) return;
            for (let i = 0; i < store.length; i++) {
                const k = store.key(i);
                const val = store.getItem(k);
                if (val && (/teemedia/i.test(val) || val.includes('Picflowpro'))) {
                    store.setItem(k, val.replace(/teemedia/gi, 'PicflowPro').replace(/Picflowpro/g, 'PicflowPro'));
                }
            }
        });
    } catch {}

    const CONFIG = {
        mode: 'auto', // 'auto' | 'remote' | 'mock'
        endpoint: 'photowedding/app.php'
    };

    const MOCK_STORAGE_KEY = 'photoSelectLocalMockState_v2';
    const CLOUD_CONFIG_KEY = 'photoSelectCloudConfig_v1';
    const DEFAULT_CLOUD_CONFIG = {
        googleApiKey: '',
        firebaseDbUrl: ''
    };
    const STATIC_SESSION_KEY = 'photoSelectStaticUserId';
    const nativeFetch = global.fetch.bind(global);
    const isLocalPreview = global.location.protocol === 'file:'
        || ['localhost', '127.0.0.1', '[::1]'].includes(global.location.hostname);
    const cloudAlbumActions = new Set([
        'load_albums', 'load_deleted_albums', 'save_album', 'import_drive_albums',
        'update_album_permission', 'delete_album', 'restore_album', 'create_share_link'
    ]);

    let backendProbePromise = null;
    let cloudSessionUser = null;
    let cloudSessionPromise = null;
    let resolvedMockMode = CONFIG.mode === 'mock'
        || global.location.protocol === 'file:'
        || /\.(pages\.dev|github\.io)$/i.test(global.location.hostname || '');

    const SESSION_UI_CACHE_KEY = 'pfSessionUiCache_v1';
    const ACCOUNT_SETTINGS_CACHE_KEY = 'pfAccountSettingsCache_v1';

    let accountCloudConfig = null;

    function writeSessionUiCache(viewUser) {
        try {
            if (!viewUser || !viewUser.id) {
                sessionStorage.removeItem(SESSION_UI_CACHE_KEY);
                return;
            }
            sessionStorage.setItem(SESSION_UI_CACHE_KEY, JSON.stringify({
                id: viewUser.id,
                name: viewUser.name || 'PicflowPro',
                email: viewUser.email || '',
                role: viewUser.role || 'studio',
                slug: viewUser.slug || '',
                logo: viewUser.logo || viewUser.avatar || '',
                planId: viewUser.planId || null,
                isSuperAdminViewing: Boolean(viewUser.isSuperAdminViewing),
                viewingStudioSlug: viewUser.viewingStudioSlug || '',
                viewingStudioName: viewUser.viewingStudioName || '',
                realAdminName: viewUser.realAdminName || '',
                realAdminEmail: viewUser.realAdminEmail || '',
                realAdminLogo: viewUser.realAdminLogo || ''
            }));
        } catch {}
    }

    function clearSessionUiCache() {
        try {
            sessionStorage.removeItem(SESSION_UI_CACHE_KEY);
            sessionStorage.removeItem(ACCOUNT_SETTINGS_CACHE_KEY);
        } catch {}
    }

    async function saveAccountSetting(action, data) {
        if (!isLocalPreview && await ensureBackendMode()) {
            const response = await fetchWorkspaceJson('/api/studio/workspace',{action,...data});
            if (!response.ok || !response.result.success) throw new Error(response.result.message || 'Không thể lưu cài đặt.');
            try { sessionStorage.removeItem(ACCOUNT_SETTINGS_CACHE_KEY); } catch {}
        }
    }

    function applyHydratedSettings(cloud, settings) {
        accountCloudConfig = cloud || {};
        const cleanSettings = settings || { theme: 'sage' };
        try { localStorage.setItem('photoSelectInterfaceSettings', JSON.stringify(cleanSettings)); } catch {}
        if (['sage', 'dark'].includes(cleanSettings.theme)) {
            document.documentElement.dataset.dashboardTheme = cleanSettings.theme === 'sage' ? 'light' : 'dark';
            document.body?.setAttribute('data-theme', cleanSettings.theme);
        }
    }

    function hydrateAccountSettings(userId) {
        const uid = String(userId || '');
        try {
            const cached = JSON.parse(sessionStorage.getItem(ACCOUNT_SETTINGS_CACHE_KEY) || 'null');
            if (cached && String(cached.userId || '') === uid) {
                applyHydratedSettings(cached.cloud, cached.settings);
                return Promise.resolve();
            }
        } catch {}
        return fetchWorkspaceJson('/api/studio/workspace', { action: 'account_settings' }).then(response => {
            if (!response.ok) return;
            const cloud = response.result.cloud || {};
            const settings = response.result.settings || { theme: 'sage' };
            applyHydratedSettings(cloud, settings);
            try {
                sessionStorage.setItem(ACCOUNT_SETTINGS_CACHE_KEY, JSON.stringify({ userId: uid, cloud, settings }));
            } catch {}
        }).catch(() => {});
    }

    function getCloudConfig() {
        if (accountCloudConfig) return accountCloudConfig;
        try {
            const stored = JSON.parse(localStorage.getItem(CLOUD_CONFIG_KEY) || '{}');
            let apiKey = String(stored.googleApiKey || DEFAULT_CLOUD_CONFIG.googleApiKey || '').trim();
            let fbUrl = String(stored.firebaseDbUrl || '').trim().replace(/\/+$/, '');
            let changed = false;
            // Xóa bỏ key cũ không hợp lệ hoặc Firebase DB công khai cũ nếu còn lưu trong trình duyệt
            if (apiKey === 'AIzaSyDDu8gjk3fzCMdiDo7TIQ4nLJsNWRaK35Q') {
                apiKey = '';
                stored.googleApiKey = '';
                changed = true;
            }
            if (fbUrl === 'https://photo-select-albums-default-rtdb.asia-southeast1.firebasedatabase.app') {
                fbUrl = '';
                stored.firebaseDbUrl = '';
                changed = true;
            }
            if (changed) {
                try { localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(stored)); } catch {}
            }
            return {
                googleApiKey: apiKey,
                firebaseDbUrl: fbUrl
            };
        } catch {
            return { ...DEFAULT_CLOUD_CONFIG };
        }
    }

    async function saveCloudConfig(cfg) {
        const clean = {
            googleApiKey: String(cfg?.googleApiKey || '').trim(),
            firebaseDbUrl: String(cfg?.firebaseDbUrl || '').trim().replace(/\/+$/, '')
        };
        if (!isLocalPreview && await ensureBackendMode()) {
            await saveAccountSetting('cloud_config_save',{cloud:clean});
            accountCloudConfig = clean;
        } else localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(clean));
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

    function toCleanSlug(raw, fallback = 'album') {
        const clean = String(raw || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[đĐ]/g, 'd')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        return clean || fallback;
    }

    async function sha256Hex(text) {
        const data = new TextEncoder().encode(String(text || ''));
        if (global.crypto?.subtle) {
            const hashBuffer = await global.crypto.subtle.digest('SHA-256', data);
            return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
        }
        // Fallback hash if crypto.subtle unavailable on insecure context
        let h = 2166136261;
        for (let i = 0; i < data.length; i += 1) {
            h ^= data[i];
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(16);
    }

    function escapeXmlText(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function createDemoSvgDataUrl(title, subtitle, palette) {
        const [bgStart, bgEnd, accent] = palette || ['#334155', '#64748b', '#f8fafc'];
        const safeTitle = escapeXmlText(title);
        const safeSubtitle = escapeXmlText(subtitle);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900" viewBox="0 0 900 900">
            <defs>
                <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stop-color="${bgStart}"/>
                    <stop offset="100%" stop-color="${bgEnd}"/>
                </linearGradient>
            </defs>
            <rect width="900" height="900" fill="url(#g)"/>
            <circle cx="450" cy="360" r="145" fill="${accent}" opacity="0.22"/>
            <circle cx="450" cy="360" r="98" fill="${accent}" opacity="0.35"/>
            <path d="M190 710 Q450 520 710 710 Z" fill="${accent}" opacity="0.25"/>
            <text x="450" y="376" font-family="sans-serif" font-size="44" font-weight="700" fill="#ffffff" text-anchor="middle">${safeTitle}</text>
            <text x="450" y="428" font-family="sans-serif" font-size="24" fill="#ffffff" opacity="0.88" text-anchor="middle">${safeSubtitle}</text>
        </svg>`;
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    }

    function getSeedDemoFolders() {
        return {
            'demo-album-dalat-01': {
                name: 'Pre-Wedding Minh & Lan - Đà Lạt',
                files: [
                    { id: 'img-dl-1001', name: 'IMG_1001.JPG', mimeType: 'image/jpeg', category: 'Đồi thông', createdTime: '2026-10-02T07:00:00Z', palette: ['#2f4858', '#33658a', '#f6ae2d'] },
                    { id: 'img-dl-1002', name: 'IMG_1002.JPG', mimeType: 'image/jpeg', category: 'Đồi thông', createdTime: '2026-10-02T07:05:00Z', palette: ['#3d5a80', '#98c1d9', '#ee6c4d'] },
                    { id: 'img-dl-1003', name: 'IMG_1003.JPG', mimeType: 'image/jpeg', category: 'Hồ Xuân Hương', createdTime: '2026-10-02T07:12:00Z', palette: ['#4a4e69', '#9a8c98', '#f2e9e4'] },
                    { id: 'img-dl-1004', name: 'IMG_1004.JPG', mimeType: 'image/jpeg', category: 'Hồ Xuân Hương', createdTime: '2026-10-02T07:18:00Z', palette: ['#264653', '#2a9d8f', '#e9c46a'] },
                    { id: 'img-dl-1005', name: 'IMG_1005.JPG', mimeType: 'image/jpeg', category: 'Phim trường', createdTime: '2026-10-02T07:25:00Z', palette: ['#6d597a', '#b56576', '#eaac8b'] },
                    { id: 'img-dl-1006', name: 'IMG_1006.JPG', mimeType: 'image/jpeg', category: 'Phim trường', createdTime: '2026-10-02T07:32:00Z', palette: ['#355070', '#6d597a', '#e56b6f'] }
                ]
            },
            'demo-album-tiectuoi-02': {
                name: 'Lễ Gia Tiên & Tiệc Cưới Hoàng Anh',
                files: [
                    { id: 'img-tc-2001', name: 'DSC_2001.JPG', mimeType: 'image/jpeg', category: 'Gia tiên', createdTime: '2026-10-01T08:00:00Z', palette: ['#7f4f24', '#936639', '#ede0d4'] },
                    { id: 'img-tc-2002', name: 'DSC_2002.JPG', mimeType: 'image/jpeg', category: 'Gia tiên', createdTime: '2026-10-01T08:10:00Z', palette: ['#582f0e', '#936639', '#e6ccb2'] },
                    { id: 'img-tc-2003', name: 'DSC_2003.JPG', mimeType: 'image/jpeg', category: 'Sảnh tiệc', createdTime: '2026-10-01T11:30:00Z', palette: ['#2b2d42', '#8d99ae', '#edf2f4'] },
                    { id: 'img-tc-2004', name: 'DSC_2004.JPG', mimeType: 'image/jpeg', category: 'Sảnh tiệc', createdTime: '2026-10-01T12:15:00Z', palette: ['#1d3557', '#457b9d', '#f1faee'] }
                ]
            },
            'demo-album-studio-03': {
                name: 'Studio Concept Minimalist 2026',
                files: [
                    { id: 'img-st-3001', name: 'RAW_3001.JPG', mimeType: 'image/jpeg', category: 'Studio', createdTime: '2026-09-28T15:00:00Z', palette: ['#22223b', '#4a4e69', '#c9ada7'] },
                    { id: 'img-st-3002', name: 'RAW_3002.JPG', mimeType: 'image/jpeg', category: 'Studio', createdTime: '2026-09-28T15:20:00Z', palette: ['#343a40', '#6c757d', '#dee2e6'] },
                    { id: 'img-st-3003', name: 'RAW_3003.JPG', mimeType: 'image/jpeg', category: 'Studio', createdTime: '2026-09-28T15:40:00Z', palette: ['#212529', '#495057', '#adb5bd'] }
                ]
            }
        };
    }

    function buildSeedMockState() {
        const today = new Date();
        const soonDate = new Date(today.getTime() + 2 * 86400000).toISOString().slice(0, 10);
        const laterDate = new Date(today.getTime() + 10 * 86400000).toISOString().slice(0, 10);
        return {
            nextId: 200,
            plans: [
                { id: 'basic', name: 'Gói Cơ bản', price: 0, storageLimitGb: 5, maxAlbums: 5, description: '5 GB lưu trữ · Tối đa 5 album · Gửi link chọn ảnh cơ bản' },
                { id: 'pro', name: 'Gói Studio Pro', price: 299000, storageLimitGb: 50, maxAlbums: 50, description: '50 GB lưu trữ · 50 album · Hợp đồng, Hóa đơn, Lọc ảnh RAW .txt' },
                { id: 'vip', name: 'Gói Studio VIP', price: 699000, storageLimitGb: 500, maxAlbums: 9999, description: '500 GB lưu trữ · Không giới hạn album · Toàn bộ tính năng & Portfolio' }
            ],
            users: [
                {
                    id: 1,
                    name: 'PicflowPro',
                    slug: 'admin',
                    role: 'superadmin',
                    email: 'studio@gmail.com',
                    phone: '0901 234 567',
                    contactEmail: 'contact@picflowpro.com',
                    zalo: '0901234567',
                    passwordHash: '8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92',
                    status: 'active',
                    planId: 'vip',
                    storageLimitGb: 500,
                    storageUsedMb: 1450,
                    created_at: '2026-09-01 08:00:00',
                    avatar: ''
                },
                {
                    id: 2,
                    name: 'Studio A',
                    slug: 'studio-a',
                    role: 'studio',
                    email: 'studio-a@gmail.com',
                    phone: '0901 234 567',
                    contactEmail: 'studio-a@gmail.com',
                    zalo: '0901234567',
                    passwordHash: '8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92',
                    status: 'active',
                    planId: 'pro',
                    storageLimitGb: 50,
                    storageUsedMb: 860,
                    created_at: '2026-10-15 09:30:00',
                    avatar: ''
                }
            ],
            albums: [
                { id: 1, user_id: 1, album_name: 'Pre-Wedding Minh & Lan - Đà Lạt', folder_id: 'demo-album-dalat-01', allow_save: 1, created_at: '2026-10-02 08:30:00', deleted_at: null },
                { id: 2, user_id: 1, album_name: 'Lễ Gia Tiên & Tiệc Cưới Hoàng Anh', folder_id: 'demo-album-tiectuoi-02', allow_save: 0, created_at: '2026-10-01 14:15:00', deleted_at: null },
                { id: 3, user_id: 1, album_name: 'Studio Concept Minimalist 2026', folder_id: 'demo-album-studio-03', allow_save: 1, created_at: '2026-09-28 19:05:00', deleted_at: null },
                { id: 4, user_id: 2, album_name: 'Studio A - Pre-Wedding Đà Lạt Minh & Lan', folder_id: 'demo-album-dalat-01', allow_save: 1, created_at: '2026-10-18 10:00:00', deleted_at: null },
                { id: 5, user_id: 2, album_name: 'Studio A - Tiệc Cưới Hoàng Anh', folder_id: 'demo-album-tiectuoi-02', allow_save: 1, created_at: '2026-10-20 14:00:00', deleted_at: null }
            ],
            driveFolders: getSeedDemoFolders(),
            savedState: {
                'photoSelectionsByAlbum:demo-album-dalat-01': ['img-dl-1001', 'img-dl-1004'],
                'photoSelectionsByAlbum:demo-album-tiectuoi-02': ['img-tc-2001']
            },
            photo_selections: [
                { id: 1, owner_user_id: 1, folder_id: 'demo-album-dalat-01', photo_id: 'img-dl-1001', photo_name: 'IMG_1001.JPG', category: 'Đồi thông', guest_name: 'Cô dâu Lan', share_token: '', selected_at: '2026-10-02 09:15:00' },
                { id: 2, owner_user_id: 1, folder_id: 'demo-album-dalat-01', photo_id: 'img-dl-1004', photo_name: 'IMG_1004.JPG', category: 'Hồ Xuân Hương', guest_name: 'Chú rể Minh', share_token: '', selected_at: '2026-10-02 09:22:00' },
                { id: 3, owner_user_id: 1, folder_id: 'demo-album-tiectuoi-02', photo_id: 'img-tc-2001', photo_name: 'DSC_2001.JPG', category: 'Gia tiên', guest_name: 'Hoàng Anh', share_token: '', selected_at: '2026-10-01 15:10:00' }
            ],
            comments: [
                { id: 1, photo_id: 'img-dl-1001', author: 'Cô dâu Lan', user_id: 0, comment_text: 'Tấm này ánh sáng đẹp quá, chỉnh màu ấm giúp em nhé!', created_at: '2026-10-02 09:15:00' },
                { id: 2, photo_id: 'img-dl-1004', author: 'Chú rể Minh', user_id: 0, comment_text: 'In ảnh cổng cỡ 60x90 tấm này.', created_at: '2026-10-02 09:22:00' }
            ],
            notifications: [
                { id: 101, user_id: 1, title: 'Khách hàng đã chọn xong ảnh', message: 'Album Pre-Wedding Minh & Lan - Đà Lạt vừa cập nhật 2 ảnh yêu thích và 2 bình luận mới.', created_at: '2026-10-02 09:25:00', is_read: 0 }
            ],
            chatMessages: [
                { sender_type: 'admin', message: 'Xin chào! Chào mừng bạn đến với nền tảng PicflowPro.' }
            ],
            photographers: [
                { id: 1, user_id: 1, name: 'Nguyễn Minh Anh', role: 'Chụp ảnh cưới chính', phone: '0903 111 222', email: 'minhanh@picflowpro.com', zalo: '0903111222', facebook: 'minhanh.photo', customerName: 'Minh & Ngọc Lan', shootLocation: 'Đà Lạt / TP.HCM', shootDates: [soonDate, laterDate], note: 'Mang thêm lens 85mm f/1.4 và flash rời cho tiệc tối.', status: 'active' },
                { id: 2, user_id: 1, name: 'Trần Quốc Thịnh', role: 'Phóng sự cưới', phone: '0908 333 444', email: 'quocthinh@picflowpro.com', zalo: '0908333444', facebook: 'quocthinh.studio', customerName: 'Gia đình Anh Huy', shootLocation: 'Quận 1, TP.HCM', shootDates: [laterDate], note: 'Có mặt trước 6h30 sáng để setup góc đón dâu.', status: 'active' },
                { id: 3, user_id: 1, name: 'Lê Hà Linh', role: 'Chân dung & Studio', phone: '0912 555 666', email: 'halinh@picflowpro.com', zalo: '0912555666', facebook: 'halinh.portrait', customerName: '', shootLocation: 'Studio Quận 3', shootDates: [], note: 'Tạm nghỉ phép đến hết tuần này.', status: 'leave' }
            ],
            contracts: [
                {
                    id: 1, user_id: 1, studioName: 'PicflowPro Studio', contractNumber: 'PS-20261002-001',
                    studioAddress: '12 Nguyễn Huệ, Quận 1, TP.HCM', studioPhone: '0901 234 567', contractDate: '2026-10-02',
                    clientName: 'Trần Minh & Ngọc Lan', clientPhone: '0987 654 321', clientEmail: 'minhlan@gmail.com',
                    servicePreset: 'Gói chụp ảnh cưới trọn gói', serviceName: 'Gói chụp ảnh cưới trọn gói', eventType: 'Chụp cưới',
                    shootDate: soonDate, shootDateSecondary: '', shootLocation: 'Đồi thông Đà Lạt & Studio', shootSchedule: 'Chụp ngoại cảnh Đà Lạt',
                    deliverables: '01 buổi chụp ngoại cảnh; 30 ảnh lớn 30x45; 200 ảnh chỉnh sửa; 01 album online.',
                    weddingAddon: 'Thêm 01 video highlight ngắn.', totalPrice: '25000000', deposit: '12000000',
                    paymentTerms: 'Đặt cọc 50% khi ký hợp đồng, thanh toán phần còn lại khi nhận ảnh.',
                    extraTerms: 'Hỗ trợ chỉnh sửa màu theo tone yêu cầu.'
                }
            ],
            customers: [
                { id: 1, user_id: 1, name: 'Trần Minh & Ngọc Lan', phone: '0987 654 321', email: 'minhlan@gmail.com', social: '0987654321', packageName: 'Gói chụp ảnh cưới trọn gói', shootDate: soonDate, budget: 25000000, status: 'confirmed', notes: 'Ưu tiên tone màu phim ấm Đà Lạt' },
                { id: 2, user_id: 1, name: 'Phạm Hoàng Anh', phone: '0909 888 777', email: 'hoanganh@gmail.com', social: '0909888777', packageName: 'Gói đám hỏi & tiệc cưới', shootDate: laterDate, budget: 18500000, status: 'shooting', notes: 'Đang hậu kỳ ảnh lễ gia tiên' },
                { id: 3, user_id: 1, name: 'Vũ Thảo Vy', phone: '0938 222 111', email: 'thaovy@gmail.com', social: 'thaovy.wedding', packageName: 'Gói chụp studio nghệ thuật', shootDate: '', budget: 9500000, status: 'lead', notes: 'Đang tư vấn concept Minimalist' }
            ],
            invoices: [
                {
                    id: 1,
                    user_id: 1,
                    invoiceNumber: 'HD-20261128-001',
                    issueDate: '2026-11-28',
                    studioName: 'PicflowPro Studio',
                    studioAddress: '12 Nguyễn Huệ, Quận 1, TP.HCM',
                    studioPhone: '0901234567',
                    clientName: 'Trần Minh & Ngọc Lan',
                    clientPhone: '0987 654 321',
                    clientAddress: 'TP.HCM',
                    items: [
                        { name: 'Album Photobook 25×35 cm (20 trang)', qty: 1, price: 1800000, note: 'Bìa da cao cấp' },
                        { name: 'Ảnh cổng Pha lê 60×90 cm', qty: 1, price: 950000, note: 'Kèm khung' },
                        { name: 'Ảnh ép gỗ 20×30 cm', qty: 5, price: 80000, note: '' }
                    ]
                }
            ],
            invoiceCatalog: [
                { id: 'cat-1318', name: 'In ảnh ép lụa 13×18 cm', price: 15000, note: 'Ép lụa mịn' },
                { id: 'cat-1521', name: 'In ảnh ép lụa 15×21 cm', price: 25000, note: 'Ép lụa mịn' },
                { id: 'cat-go-2030', name: 'Ảnh ép gỗ 20×30 cm', price: 80000, note: 'Gỗ Laminate' },
                { id: 'cat-go-3045', name: 'Ảnh ép gỗ 30×45 cm', price: 180000, note: 'Gỗ Laminate' },
                { id: 'cat-cong-6090', name: 'Ảnh cổng Pha lê 60×90 cm', price: 950000, note: 'Tráng gương kèm khung' },
                { id: 'cat-pb-2535', name: 'Album Photobook 25×35 cm (20 trang)', price: 1800000, note: 'Mở phẳng bìa da' }
            ],
            portfolio: {
                updated_at: null,
                headline: '',
                subtitle: '',
                albums: [],
                photos: []
            }
        };
    }

    function normalizePortfolioPhoto(p, fallbackAlbumId = '', fallbackAlbumName = 'Bộ sưu tập') {
        if (!p || !p.id) return null;
        const pid = String(p.id);
        const fid = String(p.folder_id || p.albumFolderId || '');
        const paid = String(p.portfolio_album_id || fallbackAlbumId || fid || '');
        const item = {
            id: pid,
            name: String(p.name || ''),
            folder_id: fid,
            portfolio_album_id: paid,
            album_name: String(p.album_name || fallbackAlbumName || 'Bộ sưu tập'),
            thumbnailLink: String(p.thumbnailLink || ''),
            thumbnailUrl: String(p.thumbnailUrl || ''),
            fullUrl: String(p.fullUrl || ''),
            mimeType: String(p.mimeType || 'image/jpeg'),
            createdTime: p.createdTime || null,
            modifiedTime: p.modifiedTime || null
        };
        if (Number(p.size) > 0) item.size = Number(p.size);
        return item;
    }

    function normalizePortfolioConfig(raw) {
        const src = (raw && typeof raw === 'object') ? raw : {};
        const rawAlbums = Array.isArray(src.albums)
            ? src.albums
            : (src.albums && typeof src.albums === 'object' ? Object.values(src.albums) : []);
        const rawPhotos = Array.isArray(src.photos)
            ? src.photos
            : (src.photos && typeof src.photos === 'object' ? Object.values(src.photos) : []);

        const flatLegacyPhotos = rawPhotos
            .map(p => normalizePortfolioPhoto(p))
            .filter(Boolean);

        const albums = rawAlbums
            .filter(a => a && (a.id || a.folder_id || a.album_name || a.name))
            .map((a, idx) => {
                const fid = String(a.folder_id || '');
                const albumId = String(a.id || (fid ? `pf-${fid}` : `pf-album-${idx + 1}`));
                const albumName = String(a.album_name || a.name || 'Bộ sưu tập');
                const rawAlbumPhotos = Array.isArray(a.photos)
                    ? a.photos
                    : (a.photos && typeof a.photos === 'object' ? Object.values(a.photos) : null);

                let albumPhotos = [];
                if (rawAlbumPhotos) {
                    albumPhotos = rawAlbumPhotos
                        .map(p => normalizePortfolioPhoto(p, albumId, albumName))
                        .filter(Boolean);
                } else {
                    const pidSet = new Set(
                        Array.isArray(a.photo_ids)
                            ? a.photo_ids.map(String)
                            : (a.photo_ids && typeof a.photo_ids === 'object' ? Object.values(a.photo_ids).map(String) : [])
                    );
                    albumPhotos = flatLegacyPhotos
                        .filter(p => {
                            if (p.portfolio_album_id && p.portfolio_album_id === albumId) return true;
                            if (fid && String(p.folder_id) === fid) {
                                return pidSet.size ? pidSet.has(String(p.id)) : true;
                            }
                            return false;
                        })
                        .map(p => ({ ...p, portfolio_album_id: albumId, album_name: albumName }));
                }

                const seenIds = new Set();
                albumPhotos = albumPhotos.filter(p => {
                    const k = String(p.id);
                    if (seenIds.has(k)) return false;
                    seenIds.add(k);
                    return true;
                });

                const coverIdRaw = a.cover_photo_id ? String(a.cover_photo_id) : '';
                const coverId = (coverIdRaw && albumPhotos.some(p => String(p.id) === coverIdRaw))
                    ? coverIdRaw
                    : String(albumPhotos[0]?.id || '');

                return {
                    id: albumId,
                    folder_id: fid,
                    album_name: albumName,
                    category: String(a.category || '').trim().toUpperCase(),
                    description: String(a.description || '').trim(),
                    order: Number.isFinite(Number(a.order)) && Number(a.order) > 0 ? Number(a.order) : idx + 1,
                    visible: a.visible === undefined ? true : Boolean(a.visible),
                    featured: a.featured === undefined ? true : Boolean(a.featured),
                    created_at: a.created_at || new Date().toISOString(),
                    cover_photo_id: coverId,
                    photo_ids: albumPhotos.map(p => String(p.id)),
                    photos: albumPhotos
                };
            })
            .sort((a, b) => (a.order - b.order));

        const photos = [];
        albums.forEach(album => {
            album.photos.forEach(p => {
                photos.push({
                    ...p,
                    portfolio_album_id: album.id,
                    album_name: album.album_name
                });
            });
        });

        return {
            updated_at: src.updated_at || null,
            headline: String(src.headline || '').trim(),
            subtitle: String(src.subtitle || '').trim(),
            albums,
            photos
        };
    }

    const RESERVED_APP_ROUTES = new Set([
        '', 'index', 'index.html', 'album', 'og', 'albums', 'albums.html', 'portfolio', 'portfolio.html',
        'login', 'login.html', 'admin', 'admin.html', 'studio-contracts', 'studio-contracts.html',
        'contracts', 'studio-invoices', 'studio-invoices.html', 'invoices',
        'studio-photographers', 'studio-photographers.html', 'team',
        'studio-customers', 'studio-customers.html', 'customers',
        'studio-reports', 'studio-reports.html', 'reports', '404.html',
        'css', 'js', 'photowedding', 'api'
    ]);

    function detectStudioSlugFromLocation() {
        try {
            const params = new URLSearchParams(global.location.search || '');
            const qSlug = String(params.get('studio') || '').trim().toLowerCase();
            if (qSlug) return qSlug;
            const parts = String(global.location.pathname || '').split('/').filter(Boolean);
            if (parts.length > 0) {
                const first = parts[0].toLowerCase().replace(/\.html$/, '');
                if (!RESERVED_APP_ROUTES.has(first) && !RESERVED_APP_ROUTES.has(parts[0].toLowerCase())) {
                    return first;
                }
            }
        } catch {}
        return '';
    }

    const IMPERSONATE_STUDIO_KEY = 'photoSelectAdminViewStudioId';
    const WORKSPACE_STUDIO_SLUG_KEY = 'workspaceStudioSlug';
    const WORKSPACE_STUDIO_NAME_KEY = 'workspaceStudioName';

    function clearStudioImpersonation() {
        try {
            sessionStorage.removeItem(IMPERSONATE_STUDIO_KEY);
            sessionStorage.removeItem(WORKSPACE_STUDIO_SLUG_KEY);
            sessionStorage.removeItem(WORKSPACE_STUDIO_NAME_KEY);
        } catch {}
    }

    function isAdminOrLoginPath(pathname = global.location.pathname) {
        return /^\/(?:admin|login)(?:\.html)?\/?$/i.test(String(pathname || ''));
    }

    if (isAdminOrLoginPath()) {
        clearStudioImpersonation();
    }

    function workspaceSlug() {
        const path = String(global.location.pathname || '');
        if (isAdminOrLoginPath(path)) {
            clearStudioImpersonation();
            return '';
        }
        const slug = detectStudioSlugFromLocation();
        if (slug && slug !== 'admin') return slug;
        return (cloudSessionUser?.role === 'superadmin' ? sessionStorage.getItem(WORKSPACE_STUDIO_SLUG_KEY) || '' : '');
    }

    function loadMockState() {
        try {
            const seeded = buildSeedMockState();
            const raw = localStorage.getItem(MOCK_STORAGE_KEY);
            if (!raw) {
                localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(seeded));
                return seeded;
            }
            const parsed = JSON.parse(raw);
            if (!parsed.driveFolders) parsed.driveFolders = getSeedDemoFolders();
            if (!Array.isArray(parsed.photo_selections)) parsed.photo_selections = [];
            if (!Array.isArray(parsed.plans) || !parsed.plans.length) parsed.plans = seeded.plans;
            if (!Array.isArray(parsed.users)) parsed.users = seeded.users;

            let stateModified = false;
            parsed.users.forEach(u => {
                if (/teemedia/i.test(String(u?.name || '')) || (Number(u?.id) === 1 && /(hd[\s-]*design|photo[\s-]*select|luna[\s-]*frame|selectphoto|teemedia|picflowpro)/i.test(String(u?.name || '')))) {
                    u.name = 'PicflowPro';
                    stateModified = true;
                }
                if (/teemedia/i.test(String(u?.slug || ''))) {
                    u.slug = 'picflowpro';
                    stateModified = true;
                }
                if (!u.slug) u.slug = toCleanSlug(u.name || `studio-${u.id}`, `studio-${u.id}`);
                if (!u.planId) u.planId = Number(u.id) === 1 ? 'vip' : 'pro';
                if (!u.storageLimitGb) u.storageLimitGb = u.planId === 'vip' ? 500 : (u.planId === 'pro' ? 50 : 5);
                if (u.storageUsedMb === undefined) u.storageUsedMb = Number(u.id) === 1 ? 1450 : 860;
            });

            // Ensure Studio A exists in users list
            if (!parsed.users.some(u => String(u.slug || '').toLowerCase() === 'studio-a')) {
                const seedStudioA = seeded.users.find(u => u.slug === 'studio-a');
                if (seedStudioA) {
                    parsed.users.push(seedStudioA);
                    stateModified = true;
                }
            }
            // Ensure Studio A seed albums exist
            if (Array.isArray(parsed.albums)) {
                parsed.albums.forEach(a => {
                    if (/teemedia/i.test(String(a.album_name || ''))) {
                        a.album_name = a.album_name.replace(/teemedia/gi, 'PicflowPro');
                        stateModified = true;
                    }
                });
                if (!parsed.albums.some(a => Number(a.user_id) === 2)) {
                    seeded.albums.filter(a => Number(a.user_id) === 2).forEach(a => parsed.albums.push(a));
                    stateModified = true;
                }
            }
            if (stateModified) {
                try { localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(parsed)); } catch {}
            }
            return parsed;
        } catch {
            return buildSeedMockState();
        }
    }

    function saveMockState(state) {
        try {
            localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(state));
        } catch (error) {
            console.warn('Không thể lưu dữ liệu cục bộ.', error);
        }
    }

    function isSuperAdminUser(u) {
        return Boolean(u && (u.role ? u.role === 'superadmin' : Number(u.id) === 1));
    }

    function formatUserSessionObj(user, extra = {}) {
        let name = String(user?.name || 'PicflowPro').trim();
        if (/teemedia/i.test(name)) name = 'PicflowPro';
        const logo = String(user?.logo || user?.avatar || '').trim();
        return {
            id: user.id,
            name: name,
            slug: user.slug || toCleanSlug(user.name, `studio-${user.id}`),
            role: user.role || (Number(user.id) === 1 ? 'superadmin' : 'studio'),
            email: user.email,
            phone: user.phone,
            planId: user.planId || 'pro',
            storageLimitGb: user.storageLimitGb || 50,
            storageUsedMb: user.storageUsedMb || 0,
            status: user.status || 'active',
            logo: logo,
            avatar: logo,
            ...extra
        };
    }

    function getAuthenticatedUser(state) {
        if (cloudSessionUser) {
            const localUser = state.users.find(u =>
                String(u.email || '').toLowerCase() === String(cloudSessionUser.email || '').toLowerCase()
                && isSuperAdminUser(u) === isSuperAdminUser(cloudSessionUser));
            if (localUser) return { ...formatUserSessionObj(localUser), ...cloudSessionUser, id: localUser.id };
            // Keep compatibility data separate from existing browser-local account IDs.
            const localId = -2 * Number(cloudSessionUser.id) - Number(isSuperAdminUser(cloudSessionUser));
            return { ...cloudSessionUser, id: localId };
        }
        if (resolvedMockMode && !isLocalPreview && CONFIG.mode !== 'mock') return null;
        const raw = localStorage.getItem(STATIC_SESSION_KEY);
        const storedId = raw === null ? 0 : Number(raw);
        if (!storedId || storedId <= 0) return null;
        const user = (state.users || []).find(u => Number(u.id) === storedId);
        if (!user || user.status === 'disabled') return null;
        return formatUserSessionObj(user);
    }

    function getStaticSessionUser(state) {
        const authUser = getAuthenticatedUser(state);
        if (!authUser) return null;

        // Super Admin may inspect a specific studio via URL slug or impersonation key
        if (isSuperAdminUser(authUser)) {
            const pathname = String(global.location.pathname || '').toLowerCase();
            if (/^\/admin(\.html|\/)?$/i.test(pathname)) {
                clearStudioImpersonation();
                return authUser;
            }
            const urlSlug = detectStudioSlugFromLocation();
            if (urlSlug) {
                const matched = (state.users || []).find(u =>
                    String(u.slug || toCleanSlug(u.name)).toLowerCase() === urlSlug
                );
                if (matched) {
                    const isOtherStudio = Number(matched.id) !== Number(authUser.id);
                    if (isOtherStudio) sessionStorage.setItem(IMPERSONATE_STUDIO_KEY, String(matched.id));
                    else sessionStorage.removeItem(IMPERSONATE_STUDIO_KEY);
                    return formatUserSessionObj(matched, {
                        isSuperAdminViewing: isOtherStudio,
                        realAdminId: authUser.id,
                        realAdminName: authUser.name || 'Super Admin',
                        realAdminEmail: authUser.email,
                        realAdminLogo: authUser.logo || authUser.avatar || ''
                    });
                }
            }
            const impId = Number(sessionStorage.getItem(IMPERSONATE_STUDIO_KEY) || 0);
            if (impId > 0 && impId !== Number(authUser.id)) {
                const impStudio = (state.users || []).find(u => Number(u.id) === impId);
                if (impStudio) {
                    return formatUserSessionObj(impStudio, {
                        isSuperAdminViewing: true,
                        realAdminId: authUser.id,
                        realAdminName: authUser.name || 'Super Admin',
                        realAdminEmail: authUser.email,
                        realAdminLogo: authUser.logo || authUser.avatar || ''
                    });
                }
            }
            return authUser;
        }

        // Regular Studio user: strictly isolated to their own account only
        sessionStorage.removeItem(IMPERSONATE_STUDIO_KEY);
        return authUser;
    }

    async function enforceRouteAccessControl() {
        if (global.location.protocol === 'file:') return;
        const pathname = String(global.location.pathname || '/');
        const lowerPath = pathname.toLowerCase();
        const search = String(global.location.search || '');
        const params = new URLSearchParams(search);

        // Public routes that never require login
        if (/^\/login(\.html)?$/i.test(lowerPath)) return;
        if (/^\/portfolio(\.html)?$/i.test(lowerPath)) return;
        if (/^\/album\/[^/]+/i.test(lowerPath)) return;
        if ((lowerPath === '/' || /^\/index(\.html)?$/i.test(lowerPath)) && (params.has('a') || params.has('share') || params.has('s'))) {
            return;
        }
        if (params.get('logout') === '1') return;

        if (!(await ensureBackendMode())) return;
        const session = await dispatchStaticAction({ action: 'session_state' });
        // Leave connection errors visible to the workspace instead of redirecting to login.
        if (!session.ok && !session.result.user) return;
        const authUser = session.result.user;
        const isAdminPage = /^\/admin(\.html|\/)?$/i.test(lowerPath);
        const urlSlug = detectStudioSlugFromLocation();

        // 1. Not logged in -> ALWAYS require login
        if (!authUser) {
            const target = pathname.replace(/^\/+/, '') || '';
            const nextUrl = target ? `/login?to=${encodeURIComponent(target)}` : '/login';
            global.location.replace(nextUrl);
            return;
        }

        // 2. Logged in as Studio user trying to access /admin -> DENY and redirect to their own studio
        if (isAdminPage && !isSuperAdminUser(authUser)) {
            global.location.replace(`/${encodeURIComponent(authUser.slug)}`);
            return;
        }

        // 3. Logged in as Studio user trying to access ANOTHER studio's URL (/studio-b) -> DENY and ask to login
        if (urlSlug && !isSuperAdminUser(authUser) && String(authUser.slug).toLowerCase() !== urlSlug) {
            global.location.replace(`/login?switch=1&to=${encodeURIComponent(urlSlug)}`);
            return;
        }
    }

    enforceRouteAccessControl();

    function enrichDemoFile(file) {
        if (file && (file.thumbnailUrl || file.fullUrl || file.dataUrl)) {
            const thumb = file.thumbnailUrl || file.dataUrl || file.fullUrl;
            const full = file.fullUrl || file.dataUrl || file.thumbnailUrl;
            return { ...file, thumbnailUrl: thumb, fullUrl: full };
        }
        const url = createDemoSvgDataUrl(file.name, file.category || 'Album', file.palette);
        return { ...file, thumbnailUrl: url, fullUrl: url };
    }

    function findDemoFileById(state, fileId) {
        for (const folder of Object.values(state.driveFolders || {})) {
            const found = (folder.files || []).find(item => String(item.id) === String(fileId));
            if (found) return enrichDemoFile(found);
        }
        return null;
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

    async function cloudGet(path) {
        const base = getActiveCloudUrl();
        if (!base) return null;
        try {
            const res = await nativeFetch(`${base}/${path}.json`);
            if (!res.ok) return null;
            return await res.json();
        } catch {
            return null;
        }
    }

    async function cloudPut(path, data) {
        const base = getActiveCloudUrl();
        if (!base) return false;
        try {
            const res = await nativeFetch(`${base}/${path}.json`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
            return res.ok;
        } catch {
            return false;
        }
    }

    const SEED_DEMO_FOLDER_IDS = new Set([
        'demo-album-dalat-01',
        'demo-album-tiectuoi-02',
        'demo-album-studio-03'
    ]);
    let workspaceSyncPromise = null;
    let lastWorkspaceSyncAt = 0;

    function mergeWorkspaceArray(localArr, cloudArr, keyFn, isSeedFn) {
        const safeLocal = Array.isArray(localArr) ? localArr : [];
        if (!Array.isArray(cloudArr)) {
            return { items: safeLocal, dirty: safeLocal.length > 0 };
        }
        const merged = [...cloudArr];
        const existing = new Set(merged.map(keyFn));
        let dirty = false;
        safeLocal.forEach(item => {
            const k = keyFn(item);
            if (!existing.has(k) && (!isSeedFn || !isSeedFn(item))) {
                merged.push(item);
                existing.add(k);
                dirty = true;
            }
        });
        return { items: merged, dirty };
    }

    function mergeWorkspaceUsers(localUsers, cloudUsers) {
        const seedDefault = buildSeedMockState().users[0];
        const { items, dirty } = mergeWorkspaceArray(
            localUsers,
            cloudUsers,
            u => String(u?.email || u?.id || '').trim().toLowerCase(),
            u => String(u?.email || '').trim().toLowerCase() === 'studio@gmail.com'
        );
        let nextDirty = dirty;
        if (!items.some(u => String(u?.email || '').trim().toLowerCase() === 'studio@gmail.com')) {
            items.unshift(seedDefault);
            nextDirty = true;
        }
        return { items, dirty: nextDirty };
    }

    async function ensureWorkspaceSynced(state, force = false) {
        // Security: Never sync tenant PII (users, customers, contracts, invoices) to unauthenticated public RTDB
        return state;
    }

    async function pushWorkspaceSection(section, data) {
        const sensitiveSections = new Set(['users', 'customers', 'contracts', 'invoices', 'photographers', 'notifications']);
        if (sensitiveSections.has(String(section || ''))) return false;
        if (!getActiveCloudUrl()) return false;
        lastWorkspaceSyncAt = Date.now();
        return cloudPut(`workspace/${section}`, data);
    }

    function syncMockPhotoSelections(state, folderId, selectedIds, guestName = 'Khách xem album', shareToken = '', photoMeta = []) {
        const cleanIds = [...new Set((selectedIds || []).map(String).filter(Boolean))];
        state.savedState[`photoSelectionsByAlbum:${folderId}`] = cleanIds;

        const metaMap = new Map((photoMeta || []).map(m => [String(m.id), m]));
        const prevMap = new Map((state.photo_selections || []).filter(r => r.folder_id === folderId).map(r => [String(r.photo_id), r]));
        state.photo_selections = (state.photo_selections || []).filter(r => r.folder_id !== folderId);

        const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
        cleanIds.forEach(pid => {
            const prev = prevMap.get(pid);
            const meta = metaMap.get(pid);
            const demo = findDemoFileById(state, pid);
            state.photo_selections.push({
                id: ++state.nextId,
                owner_user_id: 1,
                folder_id: folderId,
                photo_id: pid,
                photo_name: meta?.name || prev?.photo_name || demo?.name || pid,
                category: meta?.category || prev?.category || demo?.category || 'Album',
                guest_name: guestName || prev?.guest_name || 'Khách xem album',
                share_token: shareToken || prev?.share_token || '',
                selected_at: prev?.selected_at || now
            });
        });
    }

    async function createPasswordRecord(rawPassword) {
        const bytes = new Uint8Array(8);
        if (global.crypto?.getRandomValues) {
            global.crypto.getRandomValues(bytes);
        } else {
            for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
        }
        const salt = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
        const hash = await sha256Hex(`${salt}:${rawPassword}`);
        return { passwordSalt: salt, passwordHash: hash };
    }

    async function verifyUserPassword(userRecord, rawPassword) {
        if (!userRecord) return false;
        if (userRecord.passwordHash) {
            const candidate = userRecord.passwordSalt
                ? `${userRecord.passwordSalt}:${rawPassword}`
                : String(rawPassword || '');
            const expected = await sha256Hex(candidate);
            return expected === userRecord.passwordHash;
        }
        return String(userRecord.password || '') === String(rawPassword || '');
    }

    async function handleMockAction(payload, publishedState) {
        const state = publishedState || loadMockState();
        const action = payload?.action;
        if ([
            'session_state',
            'login',
            'register',
            'forgot',
            'load_albums',
            'load_portfolio_setup',
            'save_portfolio_setup',
            'load_public_portfolio',
            'load_deleted_albums',
            'save_album',
            'update_album_permission',
            'delete_album',
            'restore_album',
            'get_notifications',
            'photographers_list',
            'contracts_list',
            'customers_list',
            'reports_summary',
            'list_staff_accounts',
            'create_staff_account',
            'toggle_staff_account',
            'delete_staff_account'
        ].includes(action)) {
            await ensureWorkspaceSynced(
                state,
                action === 'login' ||
                    action === 'load_albums' ||
                    action === 'list_staff_accounts' ||
                    action === 'load_portfolio_setup' ||
                    action === 'load_public_portfolio'
            );
        }
        const user = publishedState ? null : getStaticSessionUser(state);

        switch (action) {
            case 'session_state':
                return { success: true, user };

            case 'login': {
                const loginId = String(payload.login_id || payload.email || '').trim().toLowerCase();
                const pw = String(payload.password || '');
                // Issue real HttpOnly JWT session cookie via /api/auth when running on server
                if (global.location.protocol !== 'file:') {
                    try {
                        const authRes = await nativeFetch('/api/auth?action=login', {
                            method: 'POST',
                            credentials: 'same-origin',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ email: loginId, password: pw })
                        });
                        if (authRes.ok) {
                            const authData = await authRes.json().catch(() => null);
                            if (authData?.success) {
                                const srvUser = authData.user || authData.studio || {};
                                const matchedLocal = (state.users || []).find(
                                    u => String(u.email || '').toLowerCase() === String(srvUser.email || loginId).toLowerCase()
                                );
                                if (matchedLocal) {
                                    sessionStorage.removeItem(IMPERSONATE_STUDIO_KEY);
                                    localStorage.setItem(STATIC_SESSION_KEY, String(matchedLocal.id));
                                    return { success: true, message: 'Đăng nhập thành công.', user: formatUserSessionObj(matchedLocal) };
                                }
                            }
                        }
                    } catch {}
                }
                let found = null;
                for (const u of (state.users || [])) {
                    const idMatch = String(u.email || '').toLowerCase() === loginId || String(u.id) === loginId;
                    if (idMatch && await verifyUserPassword(u, pw)) {
                        found = u;
                        break;
                    }
                }
                if (!found) return { success: false, message: 'Email/ID hoặc mật khẩu không đúng.' };
                if (found.status === 'disabled') return { success: false, message: 'Tài khoản này đang bị tạm khóa. Vui lòng liên hệ quản trị viên.' };
                if (found.plan_expires_at != null && found.plan_expires_at * 1000 <= Date.now()) {
                    return { success: false, message: 'Gói Studio đã hết hạn. Vui lòng liên hệ quản trị viên để gia hạn.' };
                }
                sessionStorage.removeItem(IMPERSONATE_STUDIO_KEY);
                localStorage.setItem(STATIC_SESSION_KEY, String(found.id));
                return { success: true, message: 'Đăng nhập thành công.', user: formatUserSessionObj(found) };
            }

            case 'signup_status':
                return { success: true, enabled: state.publicSignupEnabled !== false, lockedByEnv: false };

            case 'register': {
                if (state.publicSignupEnabled === false) {
                    return { success: false, code: 'signup_disabled', message: 'Chức năng tự đăng ký hiện đã đóng. Vui lòng liên hệ quản trị viên.' };
                }
                const name = String(payload.name || payload.studio_name || '').trim().slice(0, 80);
                const slug = toCleanSlug(payload.slug || name, '');
                const email = String(payload.email || '').trim().toLowerCase().slice(0, 120);
                const phone = String(payload.phone || '').trim().slice(0, 30);
                const phoneDigits = phone.replace(/[^\d]/g, '');
                const password = String(payload.password || '');
                const confirmPassword = payload.confirm_password !== undefined ? String(payload.confirm_password || '') : password;

                if (name.length < 2) return { success: false, message: 'Vui lòng nhập tên Studio (tối thiểu 2 ký tự).' };
                if (!slug || slug.length < 2 || ['admin', 'login', 'register', 'albums', 'portfolio', 'api'].includes(slug)) {
                    return { success: false, message: 'Đường dẫn Studio (slug) không hợp lệ. Vui lòng chọn tên khác.' };
                }
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { success: false, message: 'Email không đúng định dạng.' };
                if (phone && (phoneDigits.length < 8 || phoneDigits.length > 15)) return { success: false, message: 'Số điện thoại không hợp lệ.' };
                if (password.length < 6) return { success: false, message: 'Mật khẩu phải có từ 6 ký tự trở lên.' };
                if (password !== confirmPassword) return { success: false, message: 'Mật khẩu xác nhận không khớp.' };

                if ((state.users || []).some(u => String(u.email || '').toLowerCase() === email)) {
                    return { success: false, message: 'Email này đã được sử dụng trên hệ thống.' };
                }
                if ((state.users || []).some(u => String(u.slug || '').toLowerCase() === slug)) {
                    return { success: false, message: `Đường dẫn /${slug} đã có người sử dụng. Vui lòng chọn đường dẫn khác.` };
                }

                const pwRecord = await createPasswordRecord(password);
                const newStudio = {
                    id: ++state.nextId,
                    name,
                    slug,
                    role: 'studio',
                    email,
                    phone,
                    passwordSalt: pwRecord.passwordSalt,
                    passwordHash: pwRecord.passwordHash,
                    status: 'active',
                    planId: 'trial',
                    plan_expires_at: Math.floor(Date.now() / 1000) + 14 * 86400,
                    storageLimitGb: 50,
                    storageUsedMb: 0,
                    created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
                    avatar: ''
                };
                state.users.push(newStudio);
                state.notifications = Array.isArray(state.notifications) ? state.notifications : [];
                state.notifications.unshift({
                    id: ++state.nextId,
                    user_id: 1,
                    title: 'Studio mới đăng ký dùng thử 14 ngày',
                    message: `${name} (/${slug} · ${email}${phone ? ` · ${phone}` : ''}) vừa đăng ký miễn phí gói Dùng thử 14 ngày.`,
                    is_read: 0,
                    created_at: newStudio.created_at
                });
                saveMockState(state);
                sessionStorage.removeItem(IMPERSONATE_STUDIO_KEY);
                localStorage.setItem(STATIC_SESSION_KEY, String(newStudio.id));
                return {
                    success: true,
                    user: formatUserSessionObj(newStudio),
                    message: 'Đăng ký thành công! Tài khoản Dùng thử 14 ngày miễn phí đã sẵn sàng.'
                };
            }

            case 'forgot':
                return { success: false, message: 'Vui lòng liên hệ trực tiếp quản trị viên PicflowPro để được cấp lại mật khẩu.' };

            case 'logout':
                if (global.location.protocol !== 'file:') {
                    try {
                        await nativeFetch('/api/auth?action=logout', { method: 'POST', credentials: 'same-origin' });
                    } catch {}
                }
                sessionStorage.removeItem(IMPERSONATE_STUDIO_KEY);
                localStorage.setItem(STATIC_SESSION_KEY, '0');
                return { success: true };

            case 'update_phone':
            case 'update_studio_profile': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const target = state.users.find(u => Number(u.id) === Number(user.id));
                if (!target) return { success: false, message: 'Không tìm thấy tài khoản.' };
                if (payload.name !== undefined) {
                    const cleanName = String(payload.name || '').trim().slice(0, 80);
                    if (!cleanName) return { success: false, message: 'Tên Studio không được để trống.' };
                    target.name = cleanName;
                }
                if (payload.phone !== undefined) {
                    target.phone = String(payload.phone || '').trim().slice(0, 30);
                }
                if (payload.logo !== undefined) {
                    const cleanLogo = String(payload.logo || '').trim();
                    target.logo = cleanLogo;
                    target.avatar = cleanLogo;
                }
                saveMockState(state);
                await pushWorkspaceSection('users', state.users);
                const updatedSessionUser = getStaticSessionUser(state);
                syncStudioWorkspaceUI(updatedSessionUser);
                return {
                    success: true,
                    user: updatedSessionUser,
                    message: action === 'update_studio_profile'
                        ? 'Đã lưu tên và logo Studio thành công.'
                        : 'Đã cập nhật thông tin Studio.'
                };
            }

            case 'load_albums': {
                if (!user) return { success: true, data: [] };
                const uid = Number(user.id || 1);
                const active = (state.albums || []).filter(a => !a.deleted_at && Number(a.user_id || 1) === uid);
                const enriched = await Promise.all(active.map(async a => {
                    const cloudData = await cloudGet(`selections/${encodeURIComponent(a.folder_id)}`);
                    const records = cloudData?.records || (state.photo_selections || []).filter(r => r.folder_id === a.folder_id);
                    const lastRec = records[records.length - 1];
                    return {
                        ...a,
                        selected_count: records.length,
                        last_selected_at: lastRec?.selected_at || null,
                        selected_guests: [...new Set(records.map(r => r.guest_name).filter(Boolean))]
                    };
                }));
                return { success: true, data: enriched };
            }

            case 'load_portfolio_setup': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const activeAlbums = (state.albums || []).filter(a => !a.deleted_at && String(a.folder_id) !== 'test_check_folder');
                const realAlbums = activeAlbums.filter(a => !SEED_DEMO_FOLDER_IDS.has(String(a.folder_id || '')));
                const availableAlbums = realAlbums.length ? realAlbums : activeAlbums;
                return {
                    success: true,
                    portfolio: normalizePortfolioConfig(state.portfolio),
                    albums: availableAlbums
                };
            }

            case 'save_portfolio_setup': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const normalized = normalizePortfolioConfig(payload.portfolio || payload);
                normalized.updated_at = new Date().toISOString();
                state.portfolio = normalized;
                saveMockState(state);
                await pushWorkspaceSection('portfolio', normalized);
                return {
                    success: true,
                    portfolio: normalized,
                    message: 'Đã lưu và xuất bản Portfolio thành công!'
                };
            }

            case 'load_public_portfolio': {
                const portfolio = normalizePortfolioConfig(state.portfolio);
                const urlSlug = detectStudioSlugFromLocation();
                const slugMatched = urlSlug
                    ? (state.users || []).find(u => String(u.slug || toCleanSlug(u.name)).toLowerCase() === urlSlug)
                    : null;
                const primaryUser = slugMatched || user || (state.users || [])[0] || { name: 'PicflowPro', phone: '0901 234 567', contactEmail: 'contact@picflowpro.com' };
                const studioName = /teemedia/i.test(String(primaryUser.name || ''))
                    ? 'PicflowPro'
                    : (String(primaryUser.name || '').trim() || 'PicflowPro');
                const studioLogo = String(primaryUser.logo || primaryUser.avatar || '').trim();
                const resolvedPhone = primaryUser.phone || '0901 234 567';
                const resolvedEmail = primaryUser.contactEmail || primaryUser.email || 'contact@picflowpro.com';
                const resolvedZalo = String(primaryUser.zalo || resolvedPhone || '0901234567').replace(/\D+/g, '') || '0901234567';

                const visibleAlbums = portfolio.albums
                    .filter(a => a.visible !== false && Array.isArray(a.photos) && a.photos.length > 0)
                    .sort((a, b) => (a.order - b.order));

                const finalPhotos = [];
                const albums = visibleAlbums.map(a => {
                    const albumPhotos = a.photos.map(p => ({
                        id: p.id,
                        folder_id: p.folder_id,
                        portfolio_album_id: a.id,
                        album_name: a.album_name,
                        thumbnailLink: p.thumbnailLink,
                        thumbnailUrl: p.thumbnailUrl,
                        fullUrl: p.fullUrl,
                        mimeType: p.mimeType
                    }));
                    albumPhotos.forEach(p => finalPhotos.push(p));
                    const coverPhoto = albumPhotos.find(p => String(p.id) === String(a.cover_photo_id || '')) || albumPhotos[0] || null;
                    return {
                        id: a.id,
                        album_name: a.album_name,
                        category: String(a.category || '').trim().toUpperCase(),
                        description: a.description || '',
                        order: a.order,
                        featured: a.featured === undefined ? true : Boolean(a.featured),
                        created_at: a.created_at || null,
                        cover_photo_id: coverPhoto?.id || '',
                        cover_photo: coverPhoto,
                        photo_count: albumPhotos.length
                    };
                });

                return {
                    success: true,
                    curated: true,
                    updated_at: portfolio.updated_at || null,
                    headline: portfolio.headline || '',
                    subtitle: portfolio.subtitle || '',
                    studio: {
                        name: studioName,
                        logo: studioLogo,
                        phone: resolvedPhone,
                        email: resolvedEmail,
                        zalo: resolvedZalo
                    },
                    albums,
                    photos: finalPhotos
                };
            }

            case 'load_deleted_albums':
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                return { success: true, data: (state.albums || []).filter(a => a.deleted_at) };

            case 'save_album': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                if (Array.isArray(payload.uploaded_files) && payload.uploaded_files.length > 0) {
                    return { success: false, message: 'Chức năng upload ảnh trực tiếp đã được tắt. Vui lòng sử dụng link thư mục Google Drive.' };
                }
                const uid = Number(user.id || 1);
                const folderId = String(payload.folder_id || '').trim();
                if (!folderId) {
                    return { success: false, message: 'Vui lòng nhập link hoặc ID thư mục Google Drive hợp lệ.' };
                }
                const existingAlbum = state.albums.find(item => String(item.folder_id) === folderId && Number(item.user_id || 1) === uid && !item.deleted_at);
                if (existingAlbum) {
                    return { success: false, message: 'Album này đã có trong danh sách.' };
                }
                const newAlbum = {
                    id: ++state.nextId,
                    user_id: uid,
                    album_name: payload.album_name || `Album ${folderId.slice(0, 8)}`,
                    folder_id: folderId,
                    allow_save: payload.allow_save ? 1 : 0,
                    created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
                    deleted_at: null
                };
                state.albums.unshift(newAlbum);
                saveMockState(state);
                await pushWorkspaceSection('albums', state.albums);
                return { success: true, data: newAlbum };
            }

            case 'update_album_permission': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const album = state.albums.find(item => String(item.id) === String(payload.album_id));
                if (!album) return { success: false, message: 'Không tìm thấy album.' };
                album.allow_save = payload.allow_save ? 1 : 0;
                saveMockState(state);
                await pushWorkspaceSection('albums', state.albums);
                return { success: true, allow_save: album.allow_save };
            }

            case 'delete_album': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const album = state.albums.find(item => String(item.id) === String(payload.album_id));
                if (album) album.deleted_at = new Date().toISOString().replace('T', ' ').slice(0, 19);
                saveMockState(state);
                await pushWorkspaceSection('albums', state.albums);
                return { success: true };
            }

            case 'restore_album': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const album = state.albums.find(item => String(item.id) === String(payload.album_id));
                if (album) album.deleted_at = null;
                saveMockState(state);
                await pushWorkspaceSection('albums', state.albums);
                return { success: true };
            }

            case 'create_share_link': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const folderId = String(payload.folder_id || '').trim();
                const album = state.albums.find(item => String(item.folder_id) === folderId && !item.deleted_at);
                const code = String(payload.access_code || '').trim();
                const cloudCfg = getCloudConfig();
                const albumName = album?.album_name || 'Album ảnh';
                const ownerName = user?.name || 'PicflowPro';
                const allowSave = album ? (Number(album.allow_save) === 1 ? 1 : 0) : 1;
                const codeHash = code ? await sha256Hex(code) : '';

                const cloudShares = await cloudGet('workspace/shares');
                const shareMap = { ...(state.shares || {}), ...(cloudShares && typeof cloudShares === 'object' ? cloudShares : {}) };
                const baseSlug = toCleanSlug(albumName, `album-${folderId.slice(0, 6).toLowerCase()}`);
                let slug = baseSlug;
                let suffix = 2;
                while (shareMap[slug] && String(shareMap[slug].folder_id || '') !== folderId && suffix < 100) {
                    slug = `${baseSlug}-${suffix++}`;
                }

                const shareRecord = {
                    slug,
                    folder_id: folderId,
                    album_name: albumName,
                    allow_save: allowSave,
                    owner_name: ownerName,
                    access_code_hash: codeHash,
                    requires_code: Boolean(code),
                    created_at: new Date().toISOString()
                };
                state.shares = state.shares || {};
                state.shares[slug] = shareRecord;
                saveMockState(state);

                let pushedCloud = false;
                if (getActiveCloudUrl()) {
                    pushedCloud = await cloudPut(`workspace/shares/${encodeURIComponent(slug)}`, shareRecord);
                }

                const shareObj = {
                    f: folderId,
                    n: albumName,
                    a: allowSave,
                    o: ownerName
                };
                if (codeHash) shareObj.ch = codeHash;

                const token = `v1.${encodeBase64Url(shareObj)}`;
                const baseUrl = global.location.protocol === 'file:'
                    ? new URL('./index.html', global.location.href).toString()
                    : new URL('/', global.location.origin).toString();
                const shortUrl = pushedCloud
                    ? `${baseUrl}?a=${encodeURIComponent(slug)}`
                    : `${baseUrl}?share=${encodeURIComponent(token)}`;
                return {
                    success: true,
                    url: shortUrl,
                    slug,
                    requires_code: Boolean(code),
                    token
                };
            }

            case 'resolve_share_slug': {
                const slug = String(payload.slug || '').trim().toLowerCase();
                if (!slug) return { success: false, message: 'Thiếu mã album chia sẻ.' };
                let record = (await cloudGet(`workspace/shares/${encodeURIComponent(slug)}`)) || state.shares?.[slug] || null;
                if (!record || !record.folder_id) {
                    const cloudAlbums = await cloudGet('workspace/albums');
                    const albumList = Array.isArray(cloudAlbums) ? cloudAlbums : (state.albums || []);
                    const matchedBySlug = albumList.find(a => !a?.deleted_at && toCleanSlug(a.album_name) === slug);
                    if (matchedBySlug) {
                        record = {
                            slug,
                            folder_id: String(matchedBySlug.folder_id),
                            album_name: matchedBySlug.album_name || 'Album ảnh',
                            allow_save: Number(matchedBySlug.allow_save) === 1 ? 1 : 0,
                            owner_name: 'PicflowPro',
                            access_code_hash: '',
                            requires_code: false
                        };
                    }
                }
                if (!record || !record.folder_id) {
                    return { success: false, message: 'Liên kết album không tồn tại hoặc đã hết hạn.' };
                }
                const cloudAlbums = await cloudGet('workspace/albums');
                const albumList = Array.isArray(cloudAlbums) ? cloudAlbums : (state.albums || []);
                const liveAlbum = albumList.find(a => String(a?.folder_id || '') === String(record.folder_id) && !a?.deleted_at);
                const liveAllowSave = liveAlbum ? (Number(liveAlbum.allow_save) === 1 ? 1 : 0) : (Number(record.allow_save) === 1 ? 1 : 0);
                return {
                    success: true,
                    share: {
                        ...record,
                        album_name: liveAlbum?.album_name || record.album_name || 'Album ảnh',
                        allow_save: liveAllowSave
                    }
                };
            }

            case 'get_share_permission': {
                const slug = String(payload.share_slug || '').trim().toLowerCase();
                if (slug) {
                    const record = (await cloudGet(`workspace/shares/${encodeURIComponent(slug)}`)) || state.shares?.[slug];
                    if (record?.folder_id) {
                        const cloudAlbums = await cloudGet('workspace/albums');
                        const albumList = Array.isArray(cloudAlbums) ? cloudAlbums : (state.albums || []);
                        const matched = albumList.find(a => String(a?.folder_id || '') === String(record.folder_id) && !a?.deleted_at);
                        if (matched) {
                            return { success: true, allow_save: Number(matched.allow_save) === 1 };
                        }
                        return { success: true, allow_save: Boolean(record.allow_save) };
                    }
                }
                const token = String(payload.share_token || '');
                if (token.startsWith('v1.')) {
                    const decoded = decodeBase64Url(token);
                    if (decoded?.f) {
                        const cloudAlbums = await cloudGet('workspace/albums');
                        if (Array.isArray(cloudAlbums)) {
                            const matched = cloudAlbums.find(a => String(a?.folder_id || '') === String(decoded.f) && !a?.deleted_at);
                            if (matched) {
                                return { success: true, allow_save: Number(matched.allow_save) === 1 };
                            }
                        }
                    }
                    return { success: true, allow_save: decoded ? Boolean(decoded.a) : true };
                }
                return { success: true, allow_save: true };
            }

            case 'load_state': {
                const data = {};
                for (const key of (payload.keys || [])) {
                    const match = /^photoSelectionsByAlbum:(.+)$/.exec(String(key));
                    if (match) {
                        const cloud = await cloudGet(`selections/${encodeURIComponent(match[1])}`);
                        if (cloud?.selected_ids) {
                            data[key] = cloud.selected_ids;
                            continue;
                        }
                    }
                    if (key in state.savedState) data[key] = state.savedState[key];
                }
                return { success: true, data };
            }

            case 'save_state': {
                Object.entries(payload.data || {}).forEach(([k, v]) => {
                    state.savedState[k] = v;
                    const m = /^photoSelectionsByAlbum:(.+)$/.exec(k);
                    if (m) syncMockPhotoSelections(state, m[1], v);
                });
                saveMockState(state);
                return { success: true };
            }

            case 'save_photo_selection':
            case 'confirm_guest_selection': {
                const fid = String(payload.folder_id || '').trim();
                syncMockPhotoSelections(
                    state,
                    fid,
                    payload.selected_photos || [],
                    payload.guest_name || user?.name || 'Khách xem album',
                    payload.share_token || '',
                    payload.photo_meta || []
                );
                const records = (state.photo_selections || []).filter(r => r.folder_id === fid);
                await cloudPut(`selections/${encodeURIComponent(fid)}`, {
                    selected_ids: records.map(r => r.photo_id),
                    records,
                    updated_at: new Date().toISOString()
                });
                if (action === 'confirm_guest_selection') {
                    state.notifications.unshift({
                        id: ++state.nextId,
                        user_id: 1,
                        title: `Khách đã chốt chọn ${records.length} ảnh`,
                        message: `${payload.guest_name || 'Khách'} vừa gửi danh sách ${records.length} ảnh đã chọn.`,
                        created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
                        is_read: 0
                    });
                }
                saveMockState(state);
                return { success: true, total_selected: records.length, message: `Đã lưu và gửi danh sách ${records.length} ảnh đã chọn.` };
            }

            case 'load_album_selections': {
                const fid = String(payload.folder_id || '').trim();
                const cloud = await cloudGet(`selections/${encodeURIComponent(fid)}`);
                const records = cloud?.records || (state.photo_selections || []).filter(r => r.folder_id === fid);
                const selectedIds = records.length ? records.map(r => String(r.photo_id)) : (state.savedState[`photoSelectionsByAlbum:${fid}`] || []);
                const lastRec = records[records.length - 1];
                return {
                    success: true,
                    folder_id: fid,
                    selected_ids: selectedIds,
                    records,
                    summary: {
                        total_selected: selectedIds.length,
                        last_selected_at: lastRec?.selected_at || null,
                        guests: [...new Set(records.map(r => r.guest_name).filter(Boolean))]
                    }
                };
            }

            case 'load_all_comments': {
                const cloudComments = await cloudGet('comments');
                return { success: true, data: Array.isArray(cloudComments) ? cloudComments : state.comments };
            }

            case 'load_comments': {
                const cloudComments = await cloudGet('comments');
                const list = Array.isArray(cloudComments) ? cloudComments : state.comments;
                return { success: true, data: list.filter(item => String(item.photo_id) === String(payload.photo_id)) };
            }

            case 'save_comment': {
                const cloudComments = await cloudGet('comments');
                const list = Array.isArray(cloudComments) ? cloudComments : state.comments;
                const item = {
                    id: ++state.nextId,
                    photo_id: payload.photo_id,
                    author: user?.name || 'Khách xem album',
                    user_id: user?.id || 0,
                    comment_text: payload.comment_text,
                    created_at: new Date().toISOString().replace('T', ' ').slice(0, 19)
                };
                list.push(item);
                state.comments = list;
                saveMockState(state);
                await cloudPut('comments', list);
                return { success: true, data: item };
            }

            case 'get_notifications':
                return { success: true, notifications: user ? state.notifications : [] };

            case 'mark_notification_read': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const target = state.notifications.find(item => String(item.id) === String(payload.notification_id));
                if (target) target.is_read = 1;
                saveMockState(state);
                await pushWorkspaceSection('notifications', state.notifications);
                return { success: true };
            }

            case 'load_chat':
                return { success: true, conversation_id: payload.conversation_id || 'demo-conversation', data: state.chatMessages, typing: null };

            case 'contact_admin':
                state.chatMessages.push({ sender_type: 'guest', message: payload.message });
                saveMockState(state);
                return { success: true, conversation_id: 'demo-conversation', data: state.chatMessages, message: 'Đã gửi tin nhắn (Static Mode).' };

            case 'set_chat_typing':
                return { success: true, conversation_id: payload.conversation_id || 'demo-conversation' };

            case 'photographers_list': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const uid = Number(user.id || 1);
                return { success: true, photographers: (state.photographers || []).filter(x => Number(x.user_id || 1) === uid) };
            }

            case 'photographers_save': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const p = { ...(payload.photographer || {}), user_id: Number(user.id || 1) };
                if (p.id) {
                    const idx = state.photographers.findIndex(x => String(x.id) === String(p.id));
                    if (idx >= 0) state.photographers[idx] = p;
                } else {
                    p.id = ++state.nextId;
                    state.photographers.unshift(p);
                }
                saveMockState(state);
                await pushWorkspaceSection('photographers', state.photographers);
                return { success: true, photographer: p };
            }

            case 'photographers_delete':
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                state.photographers = (state.photographers || []).filter(x => String(x.id) !== String(payload.id));
                saveMockState(state);
                await pushWorkspaceSection('photographers', state.photographers);
                return { success: true };

            case 'contracts_list': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const uid = Number(user.id || 1);
                return { success: true, contracts: (state.contracts || []).filter(x => Number(x.user_id || 1) === uid) };
            }

            case 'contracts_save': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const c = { ...(payload.contract || {}), user_id: Number(user.id || 1) };
                if (c.id) {
                    const idx = state.contracts.findIndex(x => String(x.id) === String(c.id));
                    if (idx >= 0) state.contracts[idx] = c;
                } else {
                    c.id = ++state.nextId;
                    state.contracts.unshift(c);
                }
                saveMockState(state);
                await pushWorkspaceSection('contracts', state.contracts);
                return { success: true, contract: c };
            }

            case 'contracts_delete':
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                state.contracts = (state.contracts || []).filter(x => String(x.id) !== String(payload.id));
                saveMockState(state);
                await pushWorkspaceSection('contracts', state.contracts);
                return { success: true };

            case 'invoices_list': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const uid = Number(user.id || 1);
                return { success: true, invoices: (state.invoices || []).filter(x => Number(x.user_id || 1) === uid) };
            }

            case 'invoices_save': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const inv = { ...(payload.invoice || {}), user_id: user.id || 1, updated_at: new Date().toISOString() };
                state.invoices = Array.isArray(state.invoices) ? state.invoices : [];
                if (inv.id) {
                    const idx = state.invoices.findIndex(x => String(x.id) === String(inv.id));
                    if (idx >= 0) {
                        state.invoices[idx] = { ...state.invoices[idx], ...inv };
                    } else {
                        state.invoices.unshift(inv);
                    }
                } else {
                    inv.id = ++state.nextId;
                    inv.created_at = new Date().toISOString();
                    state.invoices.unshift(inv);
                }
                saveMockState(state);
                await pushWorkspaceSection('invoices', state.invoices);
                return { success: true, invoice: inv };
            }

            case 'invoices_delete':
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                state.invoices = (state.invoices || []).filter(x => String(x.id) !== String(payload.id));
                saveMockState(state);
                await pushWorkspaceSection('invoices', state.invoices);
                return { success: true };

            case 'invoice_catalog_load': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const fallback = buildSeedMockState().invoiceCatalog;
                const catalog = Array.isArray(state.invoiceCatalog) && state.invoiceCatalog.length ? state.invoiceCatalog : fallback;
                return { success: true, catalog };
            }

            case 'invoice_catalog_save': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                state.invoiceCatalog = Array.isArray(payload.catalog) ? payload.catalog : [];
                saveMockState(state);
                await pushWorkspaceSection('invoiceCatalog', state.invoiceCatalog);
                return { success: true, catalog: state.invoiceCatalog };
            }

            case 'customers_list': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const uid = Number(user.id || 1);
                return { success: true, customers: (state.customers || []).filter(x => Number(x.user_id || 1) === uid) };
            }

            case 'customers_save': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const c = { ...(payload.customer || {}), user_id: Number(user.id || 1) };
                if (c.id) {
                    const idx = state.customers.findIndex(x => String(x.id) === String(c.id));
                    if (idx >= 0) state.customers[idx] = c;
                } else {
                    c.id = ++state.nextId;
                    state.customers.unshift(c);
                }
                saveMockState(state);
                await pushWorkspaceSection('customers', state.customers);
                return { success: true, customer: c };
            }

            case 'customers_delete':
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                state.customers = (state.customers || []).filter(x => String(x.id) !== String(payload.id));
                saveMockState(state);
                await pushWorkspaceSection('customers', state.customers);
                return { success: true };

            case 'reports_summary': {
                if (!user) return { success: false, message: 'Chưa đăng nhập.' };
                const uid = Number(user.id || 1);
                const albums = (state.albums || []).filter(a => !a.deleted_at && Number(a.user_id || 1) === uid);
                const contracts = (state.contracts || []).filter(c => Number(c.user_id || 1) === uid);
                const customers = (state.customers || []).filter(c => Number(c.user_id || 1) === uid);
                const photographers = (state.photographers || []).filter(p => Number(p.user_id || 1) === uid);
                const totalContractValue = contracts.reduce((s, c) => s + (Number(c.totalPrice) || 0), 0);
                const totalContractDeposit = contracts.reduce((s, c) => s + (Number(c.deposit) || 0), 0);
                return {
                    success: true,
                    report: {
                        totalAlbums: albums.length,
                        allowedAlbums: albums.filter(a => Number(a.allow_save) === 1).length,
                        totalSelectedPhotos: (state.photo_selections || []).length,
                        totalComments: (state.comments || []).length,
                        totalPhotographers: photographers.length,
                        activePhotographers: photographers.filter(p => p.status === 'active').length,
                        totalCustomers: customers.length,
                        totalContracts: contracts.length,
                        totalContractValue,
                        totalContractDeposit,
                        recentContracts: contracts.slice(0, 6)
                    }
                };
            }

            case 'admin_overview': {
                if (!isSuperAdminUser(getAuthenticatedUser(state))) {
                    return { success: false, message: 'Bạn không có quyền truy cập trang Quản trị hệ thống.' };
                }
                const plans = Array.isArray(state.plans) ? state.plans : buildSeedMockState().plans;
                const studios = (state.users || []).map(u => {
                    const uid = Number(u.id);
                    const sAlbums = (state.albums || []).filter(a => !a.deleted_at && Number(a.user_id || 1) === uid);
                    const sCustomers = (state.customers || []).filter(c => Number(c.user_id || 1) === uid);
                    const sContracts = (state.contracts || []).filter(c => Number(c.user_id || 1) === uid);
                    const plan = plans.find(p => p.id === (u.planId || 'pro')) || plans[1] || plans[0];
                    const usedMb = Number(u.storageUsedMb || (sAlbums.length * 420));
                    const limitGb = Number(u.storageLimitGb || plan?.storageLimitGb || 50);
                    return {
                        id: u.id,
                        name: u.name,
                        slug: u.slug || toCleanSlug(u.name, `studio-${u.id}`),
                        role: u.role || (uid === 1 ? 'superadmin' : 'studio'),
                        email: u.email,
                        phone: u.phone || '',
                        status: u.status || 'active',
                        planId: u.planId || plan?.id || 'pro',
                        planName: plan?.name || 'Gói Studio Pro',
                        plan_expires_at: u.plan_expires_at ?? null,
                        storageUsedMb: usedMb,
                        storageLimitGb: limitGb,
                        albumCount: sAlbums.length,
                        customerCount: sCustomers.length,
                        contractCount: sContracts.length,
                        created_at: u.created_at || '2026-10-01 08:00:00'
                    };
                });
                return {
                    success: true,
                    studios,
                    plans,
                    publicSignupEnabled: state.publicSignupEnabled !== false,
                    publicSignupLockedByEnv: false
                };
            }

            case 'admin_set_public_signup': {
                if (!isSuperAdminUser(getAuthenticatedUser(state))) {
                    return { success: false, message: 'Bạn không có quyền thay đổi cấu hình đăng ký.' };
                }
                state.publicSignupEnabled = Boolean(payload.enabled);
                saveMockState(state);
                return {
                    success: true,
                    enabled: state.publicSignupEnabled,
                    lockedByEnv: false,
                    message: state.publicSignupEnabled
                        ? 'Đã mở tính năng đăng ký Dùng thử 14 ngày.'
                        : 'Đã khóa và ẩn tính năng đăng ký Dùng thử 14 ngày.'
                };
            }

            case 'admin_create_studio': {
                if (!isSuperAdminUser(getAuthenticatedUser(state))) {
                    return { success: false, message: 'Bạn không có quyền tạo tài khoản Studio.' };
                }
                const name = String(payload.name || '').trim();
                const slug = toCleanSlug(payload.slug || name, `studio-${Date.now().toString(36)}`);
                const email = String(payload.email || '').trim().toLowerCase();
                const phone = String(payload.phone || '').trim();
                const password = String(payload.password || '123456');
                const planId = String(payload.planId || 'pro');
                if (!name || !email || password.length < 4) {
                    return { success: false, message: 'Vui lòng nhập đầy đủ Tên Studio, Email và Mật khẩu.' };
                }
                if ((state.users || []).some(u => String(u.email || '').toLowerCase() === email)) {
                    return { success: false, message: 'Email này đã được cấp cho một Studio khác.' };
                }
                if ((state.users || []).some(u => String(u.slug || '').toLowerCase() === slug)) {
                    return { success: false, message: `Đường dẫn /${slug} đã tồn tại. Vui lòng chọn slug khác.` };
                }
                const plan = (state.plans || []).find(p => p.id === planId);
                const limitGb = Number(payload.storageLimitGb) || Number(plan?.storageLimitGb) || 50;
                const newStudio = {
                    id: ++state.nextId,
                    name,
                    slug,
                    role: 'studio',
                    email,
                    phone,
                    password,
                    status: 'active',
                    planId,
                    storageLimitGb: limitGb,
                    storageUsedMb: 0,
                    created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
                    avatar: ''
                };
                state.users.push(newStudio);
                saveMockState(state);
                await pushWorkspaceSection('users', state.users);
                try {
                    nativeFetch('/api/admin/studios', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ slug, name, email, password, phone, plan_id: planId })
                    }).catch(() => {});
                } catch {}
                return { success: true, studio: newStudio, message: `Đã tạo tài khoản ${name} (/${slug}).` };
            }

            case 'admin_update_studio': {
                if (!isSuperAdminUser(getAuthenticatedUser(state))) {
                    return { success: false, message: 'Bạn không có quyền cập nhật Studio.' };
                }
                const target = (state.users || []).find(u => Number(u.id) === Number(payload.studio_id));
                if (!target) return { success: false, message: 'Không tìm thấy Studio.' };
                if (payload.name) target.name = String(payload.name).trim();
                if (payload.slug) target.slug = toCleanSlug(payload.slug, target.slug);
                if (payload.phone !== undefined) target.phone = String(payload.phone).trim();
                if (payload.planId) {
                    target.planId = String(payload.planId);
                    const plan = (state.plans || []).find(p => p.id === target.planId);
                    if (plan && !payload.storageLimitGb) target.storageLimitGb = plan.storageLimitGb;
                }
                if (payload.storageLimitGb) target.storageLimitGb = Number(payload.storageLimitGb);
                if (payload.password && String(payload.password).length >= 4) {
                    target.password = String(payload.password);
                    delete target.passwordHash;
                    delete target.passwordSalt;
                }
                saveMockState(state);
                await pushWorkspaceSection('users', state.users);
                return { success: true, studio: target, message: `Đã cập nhật ${target.name}.` };
            }

            case 'admin_toggle_studio': {
                if (!isSuperAdminUser(getAuthenticatedUser(state))) {
                    return { success: false, message: 'Bạn không có quyền khóa/mở tài khoản Studio.' };
                }
                const target = (state.users || []).find(u => Number(u.id) === Number(payload.studio_id));
                if (!target) return { success: false, message: 'Không tìm thấy Studio.' };
                if (Number(target.id) === 1) return { success: false, message: 'Không thể khóa tài khoản Super Admin gốc.' };
                target.status = target.status === 'disabled' ? 'active' : 'disabled';
                saveMockState(state);
                await pushWorkspaceSection('users', state.users);
                try {
                    nativeFetch('/api/admin/studios', {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ id: target.id, status: target.status === 'disabled' ? 'suspended' : 'active' })
                    }).catch(() => {});
                } catch {}
                return {
                    success: true,
                    status: target.status,
                    message: target.status === 'disabled' ? `Đã tạm khóa ${target.name}.` : `Đã mở khóa ${target.name}.`
                };
            }

            case 'admin_delete_studio': {
                if (!isSuperAdminUser(getAuthenticatedUser(state))) {
                    return { success: false, message: 'Bạn không có quyền xóa Studio.' };
                }
                const targetId = Number(payload.studio_id);
                if (targetId === 1) return { success: false, message: 'Không thể xóa tài khoản quản trị hệ thống.' };
                state.users = (state.users || []).filter(u => Number(u.id) !== targetId);
                state.albums = (state.albums || []).filter(a => Number(a.user_id) !== targetId);
                state.customers = (state.customers || []).filter(c => Number(c.user_id) !== targetId);
                state.contracts = (state.contracts || []).filter(c => Number(c.user_id) !== targetId);
                saveMockState(state);
                await pushWorkspaceSection('users', state.users);
                return { success: true, message: 'Đã xóa Studio khỏi hệ thống.' };
            }

            case 'admin_save_plan': {
                if (!isSuperAdminUser(getAuthenticatedUser(state))) {
                    return { success: false, message: 'Bạn không có quyền sửa gói dịch vụ.' };
                }
                state.plans = Array.isArray(state.plans) ? state.plans : buildSeedMockState().plans;
                const pId = toCleanSlug(payload.id || payload.name, `plan-${Date.now()}`);
                const planObj = {
                    id: pId,
                    name: String(payload.name || 'Gói dịch vụ').trim(),
                    price: Number(payload.price || 0),
                    storageLimitGb: Number(payload.storageLimitGb || 50),
                    maxAlbums: Number(payload.maxAlbums || 50),
                    description: String(payload.description || '').trim()
                };
                const idx = state.plans.findIndex(p => p.id === pId);
                if (idx >= 0) state.plans[idx] = planObj;
                else state.plans.push(planObj);
                saveMockState(state);
                await pushWorkspaceSection('plans', state.plans);
                return { success: true, plans: state.plans, message: `Đã lưu ${planObj.name}.` };
            }

            case 'admin_switch_studio': {
                if (!isSuperAdminUser(getAuthenticatedUser(state))) {
                    return { success: false, message: 'Bạn không có quyền chuyển không gian Studio.' };
                }
                const target = (state.users || []).find(u =>
                    Number(u.id) === Number(payload.studio_id) ||
                    String(u.slug || '').toLowerCase() === String(payload.slug || '').toLowerCase()
                );
                if (!target) return { success: false, message: 'Không tìm thấy Studio.' };
                if (target.status === 'disabled') return { success: false, message: `Tài khoản ${target.name} đang bị khóa.` };
                if (Number(target.id) === Number(getAuthenticatedUser(state)?.id)) {
                    sessionStorage.removeItem(IMPERSONATE_STUDIO_KEY);
                } else {
                    sessionStorage.setItem(IMPERSONATE_STUDIO_KEY, String(target.id));
                }
                return { success: true, studio: target };
            }

            case 'admin_exit_studio': {
                sessionStorage.removeItem(IMPERSONATE_STUDIO_KEY);
                return { success: true };
            }

            case 'list_staff_accounts': {
                if (!user || Number(user.id) !== 1) return { success: false, message: 'Chỉ chủ Studio mới có quyền quản lý tài khoản.' };
                return {
                    success: true,
                    accounts: (state.users || []).map(u => ({
                        id: u.id,
                        name: u.name,
                        email: u.email,
                        phone: u.phone || '',
                        status: u.status || 'active'
                    }))
                };
            }

            case 'create_staff_account': {
                if (!user || Number(user.id) !== 1) return { success: false, message: 'Chỉ chủ Studio mới có quyền cấp tài khoản.' };
                const name = String(payload.name || '').trim();
                const email = String(payload.email || '').trim().toLowerCase();
                const phone = String(payload.phone || '').trim();
                const password = String(payload.password || '');
                if (!name || !email || password.length < 6) {
                    return { success: false, message: 'Vui lòng nhập đủ tên, email và mật khẩu từ 6 ký tự.' };
                }
                if ((state.users || []).some(u => String(u.email).toLowerCase() === email)) {
                    return { success: false, message: 'Email này đã tồn tại trong hệ thống.' };
                }
                const newUser = { id: ++state.nextId, name, phone, email, password, status: 'active', avatar: '' };
                state.users.push(newUser);
                saveMockState(state);
                await pushWorkspaceSection('users', state.users);
                return { success: true, message: `Đã cấp tài khoản cho ${email}.` };
            }

            case 'toggle_staff_account': {
                if (!user || Number(user.id) !== 1) return { success: false, message: 'Chỉ chủ Studio mới có quyền thao tác.' };
                const target = (state.users || []).find(u => Number(u.id) === Number(payload.user_id) && Number(u.id) !== 1);
                if (!target) return { success: false, message: 'Không tìm thấy tài khoản nhân sự.' };
                target.status = target.status === 'disabled' ? 'active' : 'disabled';
                saveMockState(state);
                await pushWorkspaceSection('users', state.users);
                return { success: true, status: target.status };
            }

            case 'delete_staff_account': {
                if (!user || Number(user.id) !== 1) return { success: false, message: 'Chỉ chủ Studio mới có quyền xóa tài khoản.' };
                const targetId = Number(payload.user_id);
                if (targetId === 1) return { success: false, message: 'Không thể xóa tài khoản quản trị chính.' };
                state.users = (state.users || []).filter(u => Number(u.id) !== targetId);
                saveMockState(state);
                await pushWorkspaceSection('users', state.users);
                return { success: true };
            }

            default:
                return { success: false, message: `Action không hỗ trợ ở Static Mode: ${action}` };
        }
    }

    async function ensureBackendMode() {
        if (resolvedMockMode) return true;
        if (CONFIG.mode === 'mock') { resolvedMockMode = true; return true; }
        if (CONFIG.mode === 'remote') return false;
        if (!backendProbePromise) {
            backendProbePromise = nativeFetch(CONFIG.endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'session_state' })
            }).then(res => {
                const ct = res.headers.get('content-type') || '';
                if (!res.ok || !ct.includes('application/json')) {
                    resolvedMockMode = true;
                }
                return resolvedMockMode;
            }).catch(() => {
                resolvedMockMode = true;
                return true;
            });
        }
        return backendProbePromise;
    }

    async function fetchWorkspaceJson(path, payload, method) {
        try {
            const response = await nativeFetch(path, {
                credentials: 'same-origin',
                cache: 'no-store',
                method: method || (payload ? 'POST':'GET'),
                ...(payload && {
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                })
            });
            const result = await response.json();
            if (result.serverAuthConfigured === false) {
                return { ok: false, status: 503, result: { success: false, message: 'Máy chủ chưa cấu hình đăng nhập và lưu album.' } };
            }
            return {
                ok: response.ok,
                status: response.status,
                result: { ...result, message: result.message || result.error }
            };
        } catch {
            return { ok: false, status: 503, result: { success: false, message: 'Không thể kết nối máy chủ để đồng bộ album.' } };
        }
    }

    function normalizeCloudUser(user, role) {
        return formatUserSessionObj(user, {
            role: role || user.role,
            logo: user.logo_url || '',
            avatar: user.logo_url || '',
            planId: user.plan_id || null,
            planExpiresAt: user.plan_expires_at ?? null
        });
    }

    function buildCloudSessionView(baseUser) {
        if (!baseUser) return null;
        if (isAdminOrLoginPath()) {
            clearStudioImpersonation();
            return baseUser;
        }
        if (isSuperAdminUser(baseUser)) {
            const activeSlug = workspaceSlug();
            if (activeSlug && activeSlug !== 'admin') {
                const storedName = sessionStorage.getItem(WORKSPACE_STUDIO_NAME_KEY) || '';
                return {
                    ...baseUser,
                    isSuperAdminViewing: true,
                    viewingStudioSlug: activeSlug,
                    viewingStudioName: storedName || activeSlug,
                    realAdminId: baseUser.id,
                    realAdminName: baseUser.name || 'Super Admin',
                    realAdminEmail: baseUser.email,
                    realAdminLogo: baseUser.logo || baseUser.avatar || ''
                };
            }
        }
        return baseUser;
    }

    function readCloudSession() {
        if (isAdminOrLoginPath()) clearStudioImpersonation();
        if (!cloudSessionPromise) {
            cloudSessionPromise = fetchWorkspaceJson('/api/auth?action=me').then(async response => {
                if (response.status === 401) {
                    clearSessionUiCache();
                    return { ok: true, result: { success: true, user: null } };
                }
                if (!response.ok || !response.result.user) return response;
                cloudSessionUser = normalizeCloudUser(response.result.user);
                if (!isSuperAdminUser(cloudSessionUser) || isAdminOrLoginPath()) {
                    clearStudioImpersonation();
                }
                const viewUser = buildCloudSessionView(cloudSessionUser);
                writeSessionUiCache(viewUser);
                // Hydrate account settings from sessionStorage or in background without blocking page render
                hydrateAccountSettings(cloudSessionUser.id);
                return { ok: true, result: { success: true, user: viewUser } };
            });
        }
        return cloudSessionPromise;
    }

    async function dispatchStaticAction(payload) {
        if (isLocalPreview || CONFIG.mode === 'mock') {
            return { ok: true, result: await handleMockAction(payload) };
        }
        switch (payload.action) {
            case 'session_state':
                return readCloudSession();
            case 'signup_status':
                return fetchWorkspaceJson('/api/auth?action=signup_status');
            case 'register': {
                const response = await fetchWorkspaceJson('/api/auth?action=register', {
                    name: payload.name || payload.studio_name,
                    slug: payload.slug,
                    email: payload.email,
                    phone: payload.phone,
                    password: payload.password,
                    confirm_password: payload.confirm_password
                });
                const user = response.result.user || response.result.studio;
                if (response.ok && response.result.success && user) {
                    cloudSessionUser = normalizeCloudUser(user, response.result.role || 'studio');
                    cloudSessionPromise = null;
                    localStorage.removeItem(STATIC_SESSION_KEY);
                    clearStudioImpersonation();
                    writeSessionUiCache(cloudSessionUser);
                    response.result.user = cloudSessionUser;
                }
                return response;
            }
            case 'get_share_permission': {
                const key = String(
                    payload.share_key ||
                    decodeBase64Url(payload.share_token)?.p ||
                    global.__SHARED_ALBUM_BOOTSTRAP__?.p ||
                    ''
                ).trim();
                if (key) return fetchWorkspaceJson(`/api/client/drive-album-permission?key=${encodeURIComponent(key)}`);
                break;
            }
            case 'login': {
                const response = await fetchWorkspaceJson('/api/auth?action=login', {
                    email: payload.login_id || payload.email, password: payload.password
                });
                const user = response.result.user || response.result.studio;
                if (response.ok && response.result.success && user) {
                    cloudSessionUser = normalizeCloudUser(user, response.result.role);
                    cloudSessionPromise = null;
                    localStorage.removeItem(STATIC_SESSION_KEY);
                    clearStudioImpersonation();
                    writeSessionUiCache(cloudSessionUser);
                    response.result.user = cloudSessionUser;
                }
                return response;
            }
            case 'logout': {
                const response = await fetchWorkspaceJson('/api/auth?action=logout', {});
                cloudSessionUser = null;
                cloudSessionPromise = null;
                localStorage.removeItem(STATIC_SESSION_KEY);
                clearStudioImpersonation();
                clearSessionUiCache();
                return response;
            }
        }

        const activityActions = ['load_state','load_album_selections','save_photo_selection','confirm_guest_selection',
            'load_all_comments','load_comments','save_comment','get_notifications','mark_notification_read'];
        if (activityActions.includes(payload.action)) {
            const query = new URLSearchParams(global.location.search);
            const share = decodeBase64Url(payload.share_token || query.get('share')) || global.__SHARED_ALBUM_BOOTSTRAP__ || null;
            const stateFolder = payload.keys?.find(key => String(key).startsWith('photoSelectionsByAlbum:'));
            const folder = payload.folder_id || stateFolder?.slice('photoSelectionsByAlbum:'.length) || share?.f || '';
            return fetchWorkspaceJson('/api/client/drive-activity', {
                ...payload, folder_id: folder, share_key: payload.share_key || share?.p || '', studio_slug: workspaceSlug()
            });
        }
        if (payload.action === 'load_public_portfolio') {
            const response = await fetchWorkspaceJson('/api/portfolio?studio='+encodeURIComponent(detectStudioSlugFromLocation() || 'admin'));
            if (!response.ok) return response;
            const {portfolio,studio}=response.result;
            return {ok:true,result:await handleMockAction(payload,{portfolio,users:[studio]})};
        }
        if (String(payload.action || '').startsWith('admin_')) {
            const path='/api/admin/studios';
            if (payload.action==='admin_set_public_signup') return fetchWorkspaceJson('/api/admin/system',{action:'set_public_signup',enabled:Boolean(payload.enabled)},'PUT');
            if (payload.action==='admin_create_studio') return fetchWorkspaceJson(path,{...payload,plan_id:payload.planId});
            if (payload.action==='admin_update_studio') return fetchWorkspaceJson(path,{id:payload.studio_id,plan_id:payload.planId,renew:payload.renew},'PUT');
            if (payload.action==='admin_delete_studio') return fetchWorkspaceJson(path+'?id='+encodeURIComponent(payload.studio_id),null,'DELETE');
            if (payload.action==='admin_exit_studio') {clearStudioImpersonation();return {ok:true,result:{success:true}};}
            const listing=await fetchWorkspaceJson(path);
            if (!listing.ok) return listing;
            if (payload.action==='admin_overview') {
                clearStudioImpersonation();
                const [plans, signupStatus] = await Promise.all([
                    fetchWorkspaceJson('/api/admin/plans'),
                    fetchWorkspaceJson('/api/auth?action=signup_status')
                ]);
                if (!plans.ok) return plans;
                return {ok:true,result:{success:true,publicSignupEnabled:signupStatus.ok ? signupStatus.result.enabled !== false : true,publicSignupLockedByEnv:Boolean(signupStatus.ok && signupStatus.result.lockedByEnv),studios:listing.result.studios.map(s=>({...s,role:'studio',status:s.status==='suspended'?'disabled':s.status,planId:s.plan_id,planName:s.plan_name,albumCount:s.album_count,contractCount:s.contract_count,customerCount:s.customer_count})),plans:plans.result.plans}};
            }
            const studio=listing.result.studios.find(s=>s.id===Number(payload.studio_id));
            if (!studio) return {ok:false,result:{message:'Không tìm thấy studio.'}};
            if(payload.action==='admin_toggle_studio') return fetchWorkspaceJson(path,{id:studio.id,status:studio.status==='active'?'suspended':'active'},'PUT');
            if(payload.action==='admin_switch_studio'){if(studio.slug==='admin'){clearStudioImpersonation();}else{sessionStorage.setItem(WORKSPACE_STUDIO_SLUG_KEY,studio.slug);sessionStorage.setItem(WORKSPACE_STUDIO_NAME_KEY,studio.name||studio.slug);}return {ok:true,result:{success:true,studio}};}
        }
        if (/^(contracts|customers|invoices|photographers)_(list|save|delete)$/.test(payload.action) ||
            ['invoice_catalog_load','invoice_catalog_save','load_portfolio_setup','save_portfolio_setup','reports_summary','update_phone','update_studio_profile','interface_settings_load','interface_settings_save','load_portfolio_draft','save_portfolio_draft','list_staff_accounts','create_staff_account','toggle_staff_account','delete_staff_account'].includes(payload.action)) {
            const response = await fetchWorkspaceJson('/api/studio/workspace',{...payload, studio_slug:workspaceSlug()});
            if (response.ok && payload.action === 'invoice_catalog_load' && response.result.catalog === null) response.result.catalog = [];
            if (response.ok && payload.action === 'load_portfolio_setup') response.result.portfolio = normalizePortfolioConfig(response.result.portfolio);
            if (response.ok && response.result.user) {
                cloudSessionPromise = null;
                writeSessionUiCache(buildCloudSessionView(normalizeCloudUser(response.result.user)));
            }
            return response;
        }
        if (!cloudAlbumActions.has(payload.action)) {
            const messages = {register:'Vui lòng liên hệ quản trị viên để được cấp tài khoản.',forgot:'Vui lòng liên hệ quản trị viên để đặt lại mật khẩu.'};
            return { ok: false, status: 400, result: {success:false,message:messages[payload.action] || 'Thao tác không được hỗ trợ.'} };
        }
        const session = await readCloudSession();
        if (!session.ok) return session;
        const user = session.result.user;
        if (!user) return { ok: false, status: 401, result: { success: false, message: 'Vui lòng đăng nhập lại.' } };
        const studioSlug = workspaceSlug();
        const response = await fetchWorkspaceJson('/api/studio/drive-albums', { ...payload, studio_slug: studioSlug });
        if (payload.action === 'create_share_link' && response.ok && response.result.success) {
            const album = response.result.data;
            const ownerStudio = response.result.studio || null;
            const shareOwnerName = String(ownerStudio?.name || user.name || 'PicFlow Studio').trim();
            const share = {
                f: album.folder_id,
                n: album.album_name,
                a: album.allow_save,
                o: shareOwnerName,
                p: album.share_key
            };
            if (ownerStudio?.phone) share.ph = String(ownerStudio.phone).trim();
            if (ownerStudio?.slug) share.ss = String(ownerStudio.slug).trim();
            const code = String(payload.access_code || '').trim();
            const codeHash = code ? await sha256Hex(code) : '';
            if (codeHash) share.ch = codeHash;
            const token = `v1.${encodeBase64Url(share)}`;
            const titleSlug = String(album.album_name || '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/đ/g, 'd')
                .replace(/Đ/g, 'd')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, 56)
                .replace(/-+$/, '') || 'album-anh';
            const shortKey = String(album.share_key || '').trim().toLowerCase().slice(0, 10);
            const cleanUrl = shortKey
                ? `${global.location.origin}/album/${titleSlug}-${shortKey}${codeHash ? `?k=${encodeURIComponent(codeHash)}` : ''}`
                : `${global.location.origin}/?share=${encodeURIComponent(token)}`;
            response.result = {
                success: true,
                token,
                requires_code: Boolean(codeHash),
                studio: ownerStudio,
                url: cleanUrl
            };
        }
        return response;
    }

    async function callJson(payload) {
        if (await ensureBackendMode()) {
            return dispatchStaticAction(payload);
        }
        const response = await nativeFetch(CONFIG.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const ct = response.headers.get('content-type') || '';
        if (CONFIG.mode === 'auto' && !ct.includes('application/json')) {
            resolvedMockMode = true;
            return dispatchStaticAction(payload);
        }
        return { ok: response.ok, result: await response.json() };
    }

    async function submitFormData(formData) {
        if (await ensureBackendMode()) {
            const action = formData.get('action');
            if (action === 'change_password' && !isLocalPreview && CONFIG.mode !== 'mock') {
                const response = await fetchWorkspaceJson('/api/auth?action=change_password', Object.fromEntries(formData));
                return {ok:response.ok && response.result.success,text:response.ok ? 'success' : response.result.message};
            }
            if (action === 'change_password') {
                const oldPw = String(formData.get('old_password') || '');
                const newPw = String(formData.get('new_password') || '');
                const confirmPw = String(formData.get('confirm_password') || '');
                if (newPw.length < 6 || newPw !== confirmPw) {
                    return { ok: false, text: 'Mật khẩu mới không hợp lệ hoặc không khớp.' };
                }
                const state = loadMockState();
                const user = getStaticSessionUser(state);
                const target = user ? state.users.find(u => u.id === user.id) : null;
                if (!target) {
                    return { ok: false, text: 'Vui lòng đăng nhập lại.' };
                }
                if (oldPw && !(await verifyUserPassword(target, oldPw))) {
                    return { ok: false, text: 'Mật khẩu hiện tại không đúng.' };
                }
                const pwRecord = await createPasswordRecord(newPw);
                delete target.password;
                target.passwordSalt = pwRecord.passwordSalt;
                target.passwordHash = pwRecord.passwordHash;
                saveMockState(state);
                await pushWorkspaceSection('users', state.users);
                return { ok: true, text: 'success' };
            }
            return { ok: false, text: 'Không hỗ trợ tác vụ này.' };
        }
        const response = await nativeFetch(CONFIG.endpoint, { method: 'POST', body: formData });
        return { ok: response.ok, text: (await response.text()).trim() };
    }

    function enrichDriveFileUrls(file) {
        if (!file || file.mimeType === 'application/vnd.google-apps.folder') return file;
        const id = String(file.id || '');
        if (!id || (typeof file.thumbnailUrl === 'string' && file.thumbnailUrl.startsWith('data:'))) return file;
        const resizedThumb = file.thumbnailLink
            ? String(file.thumbnailLink).replace(/=[sw]\d+.*$/, '=w640')
            : '';
        const resizedFull = file.thumbnailLink
            ? String(file.thumbnailLink).replace(/=[sw]\d+.*$/, '=w2048')
            : '';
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
        const directDataUrl = size === 'full' ? file.fullUrl : file.thumbnailUrl;
        if (typeof directDataUrl === 'string' && directDataUrl.startsWith('data:')) {
            return [directDataUrl];
        }
        const id = String(file.id || '');
        if (!id) return directDataUrl ? [directDataUrl] : [];
        const widthToken = size === 'full' ? 'w2048' : 'w640';
        const candidates = [];
        if (file.thumbnailLink) {
            candidates.push(String(file.thumbnailLink).replace(/=[sw]\d+.*$/, `=${widthToken}`));
            candidates.push(String(file.thumbnailLink));
        }
        if (directDataUrl && !directDataUrl.includes('drive.google.com/thumbnail')) {
            candidates.push(directDataUrl);
        }
        candidates.push(`https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=${widthToken}`);
        candidates.push(`https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=${widthToken}`);
        candidates.push(`https://drive.google.com/uc?export=view&id=${encodeURIComponent(id)}`);
        return [...new Set(candidates.filter(Boolean))];
    }

    const driveBlobUrlCache = new Map();
    const driveBlobQueue = [];
    let driveBlobActiveCount = 0;

    function runNextDriveBlobJob() {
        if (driveBlobActiveCount >= 4 || !driveBlobQueue.length) return;
        const job = driveBlobQueue.shift();
        driveBlobActiveCount += 1;
        Promise.resolve()
            .then(job.task)
            .then(job.resolve, job.reject)
            .finally(() => {
                driveBlobActiveCount = Math.max(0, driveBlobActiveCount - 1);
                runNextDriveBlobJob();
            });
    }

    function fetchDriveBlobUrl(fileId) {
        const key = String(fileId || '');
        if (!key) return Promise.reject(new Error('Missing file id'));
        if (driveBlobUrlCache.has(key)) return driveBlobUrlCache.get(key);
        const promise = new Promise((resolve, reject) => {
            driveBlobQueue.push({
                resolve,
                reject,
                task: async () => {
                    const blob = await driveDownloadBlob(key);
                    if (!blob || !blob.size || (blob.type && blob.type.includes('text/html'))) {
                        throw new Error('Invalid image blob');
                    }
                    return URL.createObjectURL(blob);
                }
            });
            runNextDriveBlobJob();
        }).catch(err => {
            driveBlobUrlCache.delete(key);
            throw err;
        });
        driveBlobUrlCache.set(key, promise);
        return promise;
    }

    let driveImageBindSeq = 0;
    function bindDriveImage(imgEl, fileOrId, size = 'thumb', onFinalFail = null) {
        if (!imgEl) return;
        const token = String(++driveImageBindSeq);
        imgEl.dataset.driveBindToken = token;
        imgEl.referrerPolicy = 'no-referrer';
        const candidates = getDriveImageCandidates(fileOrId, size);
        const fileId = String((fileOrId && typeof fileOrId === 'object') ? (fileOrId.id || '') : (fileOrId || ''));
        if (!candidates.length) {
            onFinalFail?.();
            return;
        }
        let idx = 0;
        let triedBlobFallback = false;
        imgEl.onerror = () => {
            if (imgEl.dataset.driveBindToken !== token) return;
            idx += 1;
            if (idx < candidates.length) {
                imgEl.src = candidates[idx];
                return;
            }
            if (!triedBlobFallback && fileId && !candidates[0].startsWith('data:') && getActiveDriveApiKey()) {
                triedBlobFallback = true;
                fetchDriveBlobUrl(fileId).then(objectUrl => {
                    if (imgEl.dataset.driveBindToken !== token) return;
                    imgEl.onerror = () => {
                        if (imgEl.dataset.driveBindToken !== token) return;
                        imgEl.onerror = null;
                        onFinalFail?.();
                    };
                    imgEl.src = objectUrl;
                }).catch(() => {
                    if (imgEl.dataset.driveBindToken !== token) return;
                    imgEl.onerror = null;
                    onFinalFail?.();
                });
                return;
            }
            imgEl.onerror = null;
            onFinalFail?.();
        };
        imgEl.src = candidates[0];
    }

    function reconcileDriveFolderState(state, folderId, liveFiles, pageToken = '') {
        state.driveFolders = state.driveFolders || {};
        const prevFolder = state.driveFolders[folderId];
        const hadPrevCache = Boolean(prevFolder && !prevFolder.isFallbackDemo && Array.isArray(prevFolder.files));
        let addedCount = 0;
        let removedCount = 0;

        if (!pageToken) {
            const prevFiles = hadPrevCache ? prevFolder.files : [];
            const prevIds = new Set(prevFiles.map(f => String(f.id)));
            const nextIds = new Set(liveFiles.map(f => String(f.id)));
            if (hadPrevCache) {
                addedCount = liveFiles.filter(f => !prevIds.has(String(f.id))).length;
                const removedIds = prevFiles.filter(f => !nextIds.has(String(f.id))).map(f => String(f.id));
                removedCount = removedIds.length;
                if (removedIds.length > 0) {
                    const removedSet = new Set(removedIds);
                    const selKey = `photoSelectionsByAlbum:${folderId}`;
                    if (Array.isArray(state.savedState?.[selKey])) {
                        state.savedState[selKey] = state.savedState[selKey].filter(id => !removedSet.has(String(id)));
                    }
                    if (Array.isArray(state.photo_selections)) {
                        state.photo_selections = state.photo_selections.filter(
                            rec => !(String(rec.folder_id) === String(folderId) && removedSet.has(String(rec.photo_id)))
                        );
                    }
                }
            }
            const albumObj = (state.albums || []).find(a => String(a.folder_id) === String(folderId));
            state.driveFolders[folderId] = {
                name: prevFolder?.name || albumObj?.album_name || `Album Google Drive (${folderId.slice(0, 8)})`,
                files: liveFiles.map(f => ({
                    id: f.id,
                    name: f.name,
                    mimeType: f.mimeType,
                    size: f.size,
                    createdTime: f.createdTime,
                    modifiedTime: f.modifiedTime,
                    thumbnailLink: f.thumbnailLink,
                    hasThumbnail: f.hasThumbnail,
                    webContentLink: f.webContentLink
                })),
                isFallbackDemo: false,
                lastSyncedAt: new Date().toISOString()
            };
            if (isLocalPreview) saveMockState(state);
        }

        return {
            addedCount,
            removedCount,
            total: liveFiles.length,
            hasPreviousCache: hadPrevCache
        };
    }

    async function driveMeta(folderId) {
        if (await ensureBackendMode()) {
            const state = isLocalPreview ? loadMockState() : {driveFolders:{}};
            const existing = state.driveFolders[folderId];
            if (/^demo-/i.test(String(folderId)) && existing && !existing.isFallbackDemo) {
                return { ok: true, result: { id: folderId, name: existing.name } };
            }
            let lastError = null;
            if (global.location.protocol !== 'file:') {
                try {
                    const proxyRes = await nativeFetch(`/api/drive?mode=meta&folder_id=${encodeURIComponent(folderId)}`);
                    const proxyData = await proxyRes.json().catch(() => null);
                    if (proxyRes.ok && proxyData && proxyData.name) {
                        return { ok: true, result: proxyData };
                    }
                    if (proxyData?.error) lastError = proxyData;
                } catch {}
            }
            const apiKey = getActiveDriveApiKey();
            if (apiKey) {
                const res = await nativeFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name,trashed&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(apiKey)}`);
                const data = await res.json().catch(() => ({}));
                if (res.ok && data?.trashed) {
                    return { ok: false, result: { error: { code: 'DRIVE_NOT_FOUND', status: 404, message: 'Thư mục Google Drive đã bị xóa hoặc đang nằm trong thùng rác.' } } };
                }
                if (res.ok) return { ok: true, result: data };
                if (res.status === 404) {
                    return { ok: false, result: { error: { code: 'DRIVE_NOT_FOUND', status: 404, message: 'Thư mục Google Drive đã bị xóa hoặc không còn tồn tại.' } } };
                }
                if (res.status === 401 || res.status === 403) {
                    return { ok: false, result: { error: { code: 'DRIVE_FORBIDDEN', status: 403, message: 'Thư mục Google Drive đang ở chế độ riêng tư hoặc không có quyền truy cập.' } } };
                }
            }
            if (lastError) return { ok: false, result: lastError };
            if (!isLocalPreview) return {ok:false,result:{error:{message:'Không thể kiểm tra thư mục Google Drive.'}}};
            return { ok: true, result: { id: folderId, name: existing?.name || `Album Google Drive (${folderId.slice(0, 8)})` } };
        }
        const response = await nativeFetch(`${CONFIG.endpoint}?drive_proxy=meta&folder_id=${encodeURIComponent(folderId)}`);
        return { ok: response.ok, result: await response.json() };
    }

    async function driveList(folderId, pageToken = '') {
        if (await ensureBackendMode()) {
            const state = isLocalPreview ? loadMockState() : {driveFolders:{}};
            const folder = state.driveFolders[folderId];
            if (/^demo-/i.test(String(folderId)) && folder && !folder.isFallbackDemo && Array.isArray(folder.files)) {
                return {
                    ok: true,
                    result: {
                        files: folder.files.map(enrichDemoFile),
                        nextPageToken: '',
                        isFallbackDemo: false
                    }
                };
            }

            let lastError = null;
            // 1. Ưu tiên đọc trực tiếp thư mục Google Drive công khai qua Cloudflare Pages Function (/api/drive)
            if (global.location.protocol !== 'file:' && !/^demo-|^upload-/i.test(String(folderId))) {
                try {
                    const ptQuery = pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : '';
                    const proxyRes = await nativeFetch(`/api/drive?mode=list&folder_id=${encodeURIComponent(folderId)}${ptQuery}`);
                    const proxyData = await proxyRes.json().catch(() => null);
                    if (proxyRes.ok && proxyData && Array.isArray(proxyData.files)) {
                        const syncInfo = reconcileDriveFolderState(state, folderId, proxyData.files, pageToken);
                        return {
                            ok: true,
                            result: {
                                ...proxyData,
                                files: proxyData.files.map(enrichDriveFileUrls),
                                isFallbackDemo: false,
                                syncInfo
                            }
                        };
                    }
                    if (proxyData?.error) {
                        lastError = proxyData;
                    }
                } catch {}
            }

            // 2. Nếu có Google Drive API Key cá nhân, gọi trực tiếp Drive API v3
            const apiKey = getActiveDriveApiKey();
            if (apiKey) {
                const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
                const pt = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
                const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,size,createdTime,modifiedTime,thumbnailLink,hasThumbnail,webContentLink)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true${pt}&key=${encodeURIComponent(apiKey)}`;
                const res = await nativeFetch(url);
                const data = await res.json().catch(() => ({}));
                if (res.ok && Array.isArray(data.files)) {
                    if (data.files.length === 0 && !pageToken) {
                        try {
                            const metaRes = await nativeFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,trashed&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(apiKey)}`);
                            const metaData = await metaRes.json().catch(() => null);
                            if (metaRes.status === 404 || metaData?.trashed) {
                                return { ok: false, result: { error: { code: 'DRIVE_NOT_FOUND', status: 404, message: 'Thư mục Google Drive đã bị xóa hoặc đang nằm trong thùng rác.' } } };
                            }
                        } catch {}
                    }
                    const syncInfo = reconcileDriveFolderState(state, folderId, data.files, pageToken);
                    return {
                        ok: true,
                        result: {
                            ...data,
                            files: data.files.map(enrichDriveFileUrls),
                            isFallbackDemo: false,
                            syncInfo
                        }
                    };
                }
                if (res.status === 404) {
                    return { ok: false, result: { error: { code: 'DRIVE_NOT_FOUND', status: 404, message: 'Thư mục Google Drive đã bị xóa hoặc không còn tồn tại.' } } };
                }
                if (res.status === 401 || res.status === 403) {
                    return { ok: false, result: { error: { code: 'DRIVE_FORBIDDEN', status: 403, message: 'Thư mục Google Drive đang ở chế độ riêng tư hoặc không có quyền truy cập.' } } };
                }
                if (data?.error?.message) {
                    lastError = { error: { code: 'DRIVE_ERROR', status: res.status, message: data.error.message } };
                }
            }

            if (lastError) {
                return { ok: false, result: lastError };
            }

            return {
                ok: false,
                result: {
                    error: {
                        code: 'DRIVE_ERROR',
                        status: 400,
                        message: 'Không thể đồng bộ dữ liệu từ Google Drive. Vui lòng kiểm tra lại đường link thư mục hoặc quyền chia sẻ công khai.'
                    }
                }
            };
        }
        const tokenQuery = pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : '';
        const response = await nativeFetch(`${CONFIG.endpoint}?drive_proxy=list&folder_id=${encodeURIComponent(folderId)}${tokenQuery}`);
        return { ok: response.ok, result: await response.json() };
    }

    function getDriveProxyDownloadUrl(photoOrId, filename = '') {
        const fileId = typeof photoOrId === 'string'
            ? photoOrId.trim()
            : String(photoOrId?.id || '').trim();
        if (!fileId || fileId.startsWith('img-')) return '';
        const cleanFilename = String(filename || (typeof photoOrId === 'object' ? photoOrId?.name : '') || '').trim();
        const filenameQuery = cleanFilename ? `&filename=${encodeURIComponent(cleanFilename)}` : '';
        if (resolvedMockMode) {
            if (isLocalPreview || CONFIG.mode === 'mock') return '';
            return `/api/drive?mode=download&file_id=${encodeURIComponent(fileId)}${filenameQuery}`;
        }
        return `${CONFIG.endpoint}?drive_proxy=download&file_id=${encodeURIComponent(fileId)}${filenameQuery}`;
    }

    async function verifyDownloadedBlobIntegrity(blob, expectedLength = 0, filename = '') {
        if (!blob || blob.size === 0) {
            const err = new Error('Tệp ảnh tải về bị rỗng.');
            err.status = 502;
            throw err;
        }
        if (blob.type && /text\/html/i.test(blob.type)) {
            const err = new Error('Google Drive trả về trang xác nhận thay vì tệp ảnh gốc.');
            err.status = 502;
            throw err;
        }
        if (expectedLength > 0 && blob.size < expectedLength) {
            const err = new Error(`Ảnh tải thiếu dữ liệu (${blob.size}/${expectedLength} bytes).`);
            err.status = 502;
            throw err;
        }
        const isJpeg = (blob.type && blob.type.toLowerCase().includes('jpeg')) || /\.jpe?g$/i.test(String(filename || ''));
        if (isJpeg && expectedLength === 0 && blob.size > 4096) {
            const tail = new Uint8Array(await blob.slice(Math.max(0, blob.size - 8192)).arrayBuffer());
            let hasEoi = false;
            for (let i = tail.length - 2; i >= 0; i -= 1) {
                if (tail[i] === 0xff && tail[i + 1] === 0xd9) {
                    hasEoi = true;
                    break;
                }
            }
            if (!hasEoi) {
                let hasMp4 = false;
                for (let i = 0; i <= tail.length - 4; i += 1) {
                    if ((tail[i] === 0x66 && tail[i + 1] === 0x74 && tail[i + 2] === 0x79 && tail[i + 3] === 0x70)
                        || (tail[i] === 0x6d && tail[i + 1] === 0x6f && tail[i + 2] === 0x6f && tail[i + 3] === 0x76)) {
                        hasMp4 = true;
                        break;
                    }
                }
                if (!hasMp4) {
                    const err = new Error('Ảnh JPEG bị cắt cụt giữa chừng.');
                    err.status = 502;
                    throw err;
                }
            }
        }
        return blob;
    }

    async function driveDownloadBlob(fileId, signal, filename = '') {
        const cleanId = String(fileId || '').trim();
        if (await ensureBackendMode()) {
            const file = isLocalPreview ? findDemoFileById(loadMockState(), cleanId) : null;
            if (file) {
                const response = await nativeFetch(file.fullUrl, { signal });
                return response.blob();
            }

            // 1. Ưu tiên gọi Cloudflare Pages Function same-origin (/api/drive?mode=download) — không lỗi CORS trên di động & desktop
            if (!isLocalPreview && CONFIG.mode !== 'mock') {
                const filenameQuery = filename ? `&filename=${encodeURIComponent(filename)}` : '';
                const proxyUrl = `/api/drive?mode=download&file_id=${encodeURIComponent(cleanId)}${filenameQuery}`;
                const response = await nativeFetch(proxyUrl, { cache: 'no-store', signal, credentials: 'same-origin' });
                if (response.ok) {
                    const expectedLength = Number(response.headers.get('content-length') || 0);
                    const blob = await response.blob();
                    return verifyDownloadedBlobIntegrity(blob, expectedLength, filename);
                }
                let serverMsg = '';
                try {
                    const errJson = await response.json();
                    serverMsg = errJson?.error?.message || '';
                } catch {}
                if (response.status === 404 || response.status === 403 || response.status === 401) {
                    const err = new Error(serverMsg || `Không thể tải ảnh từ Google Drive (${response.status}).`);
                    err.status = response.status;
                    throw err;
                }
                if (serverMsg && !getActiveDriveApiKey()) {
                    const err = new Error(serverMsg);
                    err.status = response.status;
                    throw err;
                }
            }

            // 2. Fallback gọi trực tiếp Google Drive API v3 nếu có API key cá nhân
            const apiKey = getActiveDriveApiKey();
            if (!apiKey) {
                const err = new Error('Không thể tải ảnh gốc từ Google Drive. Vui lòng thử lại.');
                err.status = 502;
                throw err;
            }
            const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(apiKey)}`;
            const response = await nativeFetch(url, { signal });
            if (!response.ok) {
                const err = new Error(`Không thể tải ảnh từ Drive (${response.status}).`);
                err.status = response.status;
                throw err;
            }
            const expectedLength = Number(response.headers.get('content-length') || 0);
            const blob = await response.blob();
            return verifyDownloadedBlobIntegrity(blob, expectedLength, filename);
        }
        const filenameQuery = filename ? `&filename=${encodeURIComponent(filename)}` : '';
        const response = await nativeFetch(`${CONFIG.endpoint}?drive_proxy=download&file_id=${encodeURIComponent(cleanId)}${filenameQuery}`, { cache: 'no-store', signal });
        if (!response.ok) {
            const text = await response.text().catch(() => '');
            const err = new Error(text ? text.replace(/<.*?>/g, '').trim() : 'Không thể tải ảnh.');
            err.status = response.status;
            throw err;
        }
        const expectedLength = Number(response.headers.get('content-length') || 0);
        const blob = await response.blob();
        return verifyDownloadedBlobIntegrity(blob, expectedLength, filename);
    }

    // Intercept fetch('photowedding/app.php...') for legacy inline scripts (index.js, login, contracts, photographers) on static hosts
    global.fetch = async function patchedFetch(input, init) {
        const urlStr = typeof input === 'string' ? input : (input?.url || '');
        if (!urlStr.includes('photowedding/app.php')) {
            return nativeFetch(input, init);
        }
        if (!(await ensureBackendMode())) {
            return nativeFetch(input, init);
        }

        const urlObj = new URL(urlStr, global.location.href);
        if (urlObj.searchParams.has('drive_proxy')) {
            const mode = urlObj.searchParams.get('drive_proxy');
            if (mode === 'meta') {
                const { ok, result } = await driveMeta(urlObj.searchParams.get('folder_id') || '');
                const errStatus = Number(result?.error?.status || 400);
                return new Response(JSON.stringify(result), { status: ok ? 200 : errStatus, headers: { 'Content-Type': 'application/json' } });
            }
            if (mode === 'list') {
                const { ok, result } = await driveList(urlObj.searchParams.get('folder_id') || '', urlObj.searchParams.get('page_token') || '');
                const errStatus = Number(result?.error?.status || 400);
                return new Response(JSON.stringify(result), { status: ok ? 200 : errStatus, headers: { 'Content-Type': 'application/json' } });
            }
            if (mode === 'download') {
                try {
                    const blob = await driveDownloadBlob(
                        urlObj.searchParams.get('file_id') || '',
                        init?.signal,
                        urlObj.searchParams.get('filename') || ''
                    );
                    return new Response(blob, { status: 200, headers: { 'Content-Type': blob.type || 'image/jpeg' } });
                } catch (err) {
                    const status = Number(err?.status) >= 400 ? Number(err.status) : 502;
                    return new Response(err?.message || 'Không thể tải ảnh.', {
                        status,
                        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
                    });
                }
            }
        }

        if (init?.body instanceof FormData || (typeof init?.body === 'string' && init.body.includes('action=change_password') && !init.body.trim().startsWith('{'))) {
            let fd = init.body;
            if (!(fd instanceof FormData)) {
                const params = new URLSearchParams(fd);
                fd = new FormData();
                params.forEach((v, k) => fd.append(k, v));
            }
            const { ok, text } = await submitFormData(fd);
            return new Response(text, { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        }

        let bodyObj = {};
        if (typeof init?.body === 'string' && init.body.trim()) {
            try { bodyObj = JSON.parse(init.body); } catch {}
        }
        const { result, status: serverStatus } = await dispatchStaticAction(bodyObj);
        const status = serverStatus || (result && result.success === false && (bodyObj.action === 'login' || bodyObj.action === 'register')
            ? (bodyObj.action === 'login' ? 401 : 400)
            : 200);
        return new Response(JSON.stringify(result), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    };

        // Handle ?logout=1 cleanly on static hosts (GitHub Pages)
        const bootParams = new URLSearchParams(global.location.search);
        if (bootParams.get('logout') === '1') {
            ensureBackendMode().then(async isStatic => {
                if (isStatic) {
                    const { ok } = await dispatchStaticAction({ action: 'logout' });
                    if (ok) global.location.replace(global.location.protocol === 'file:' ? 'login.html' : '/login');
                }
            });
        }

        document.addEventListener('click', async event => {
            const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
            if (!link) return;
            const href = link.getAttribute('href') || '';
            if (href.includes('logout=1')) {
                event.preventDefault();
                if (await ensureBackendMode()) {
                    const { ok } = await dispatchStaticAction({ action: 'logout' });
                    if (ok) global.location.href = global.location.protocol === 'file:' ? 'login.html' : '/login';
                } else {
                    global.location.href = link.href;
                }
            }
        });

        const DEFAULT_BRAND_LOGO = 'photowedding/logo/picflowpro-monogram.svg';

        function compressLogoFile(file, maxSize = 256) {
            return new Promise((resolve, reject) => {
                if (!file || !file.type.startsWith('image/')) {
                    reject(new Error('Vui lòng chọn tệp hình ảnh (PNG, JPG, SVG, WebP).'));
                    return;
                }
                const reader = new FileReader();
                reader.onerror = () => reject(new Error('Không thể đọc tệp logo.'));
                reader.onload = () => {
                    const dataUrl = String(reader.result || '');
                    if (file.type === 'image/svg+xml' || dataUrl.length <= 45000) {
                        resolve(dataUrl);
                        return;
                    }
                    const img = new Image();
                    img.onerror = () => resolve(dataUrl);
                    img.onload = () => {
                        const scale = Math.min(1, maxSize / Math.max(img.width || maxSize, img.height || maxSize));
                        const w = Math.max(1, Math.round((img.width || maxSize) * scale));
                        const h = Math.max(1, Math.round((img.height || maxSize) * scale));
                        const canvas = document.createElement('canvas');
                        canvas.width = w;
                        canvas.height = h;
                        const ctx = canvas.getContext('2d');
                        if (!ctx) { resolve(dataUrl); return; }
                        ctx.drawImage(img, 0, 0, w, h);
                        resolve(canvas.toDataURL('image/png'));
                    };
                    img.src = dataUrl;
                };
                reader.readAsDataURL(file);
            });
        }

        function syncStudioWorkspaceUI(overrideUser = null) {
            if (isAdminOrLoginPath()) clearStudioImpersonation();
            const hosted = !isLocalPreview && CONFIG.mode !== 'mock';
            const state = hosted ? null : loadMockState();
            const authUser = hosted ? cloudSessionUser : getAuthenticatedUser(state);
            const user = overrideUser || (hosted ? buildCloudSessionView(authUser) : getStaticSessionUser(state));
            const sidebarNav = document.querySelector('.sidebar-nav, .studio-sidebar-nav');

            if (sidebarNav) {
                const isHomeSidebar = sidebarNav.classList.contains('studio-sidebar-nav');
                const existingAdminLink = sidebarNav.querySelector('[data-admin-nav-link]');
                if (!isSuperAdminUser(authUser)) {
                    // Studio accounts NEVER see the Super Admin tab
                    if (existingAdminLink) existingAdminLink.remove();
                } else if (!existingAdminLink) {
                    // Place below divider (above Xem Portfolio) so main menu items NEVER jump
                    const adminLink = document.createElement('a');
                    adminLink.className = isHomeSidebar ? 'studio-sidebar-link' : 'sidebar-link';
                    adminLink.href = global.location.protocol === 'file:' ? 'admin.html' : '/admin';
                    adminLink.setAttribute('data-admin-nav-link', '1');
                    if (/^\/admin(\.html|\/)?$/i.test(global.location.pathname)) {
                        adminLink.setAttribute('aria-current', 'page');
                    }
                    const iconClass = isHomeSidebar ? 'studio-sidebar-icon' : 'sidebar-icon';
                    adminLink.innerHTML = `<span class="${iconClass}" aria-hidden="true">admin_panel_settings</span><span>Quản trị Studio (Admin)</span>`;
                    adminLink.addEventListener('click', () => {
                        clearStudioImpersonation();
                    });
                    const divider = sidebarNav.querySelector('.sidebar-divider, .studio-sidebar-divider');
                    if (divider && divider.nextSibling) {
                        sidebarNav.insertBefore(adminLink, divider.nextSibling);
                    } else {
                        sidebarNav.appendChild(adminLink);
                    }
                } else if (existingAdminLink && existingAdminLink.dataset.exitBound !== '1') {
                    existingAdminLink.dataset.exitBound = '1';
                    existingAdminLink.addEventListener('click', () => {
                        clearStudioImpersonation();
                    });
                }
            }
            if (!user) return;

            const isViewingOtherStudio = Boolean(user.isSuperAdminViewing);
            const studioName = String((isViewingOtherStudio && user.viewingStudioName) ? user.viewingStudioName : (user.name || 'PicflowPro')).trim() || 'PicflowPro';
            const studioLogo = String(user.logo || user.avatar || '').trim();
            const accountName = isViewingOtherStudio
                ? (String(user.realAdminName || authUser?.name || 'Super Admin').trim())
                : studioName;
            const accountEmail = isViewingOtherStudio
                ? (String(user.realAdminEmail || authUser?.email || '').trim())
                : String(user.email || '').trim();
            const accountLogo = isViewingOtherStudio
                ? String(user.realAdminLogo || authUser?.logo || authUser?.avatar || '').trim()
                : studioLogo;

            const planName = user.planId === 'trial' ? 'Dùng thử 14 ngày' : user.planId === 'annual' ? 'Gói 1 năm' : 'Không gian làm việc';

            const accCopyStrong = document.querySelector('.sidebar-account-copy strong, .studio-sidebar-account-copy strong');
            const accCopySmall = document.querySelector('.sidebar-account-copy small, .studio-sidebar-account-copy small');
            const accMark = document.querySelector('.sidebar-account-mark, .studio-sidebar-mark');
            if (accCopyStrong) accCopyStrong.textContent = studioName;
            if (accCopySmall) accCopySmall.textContent = planName;
            if (accMark) {
                if (studioLogo) {
                    accMark.innerHTML = `<img src="${studioLogo.replace(/"/g, '&quot;')}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block;">`;
                } else {
                    const initials = studioName.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
                    accMark.textContent = initials || 'PF';
                }
            }

            const shareSearch = new URLSearchParams(global.location.search);
            const isSharedCustomerView = shareSearch.has('share') || shareSearch.has('a') || shareSearch.has('s') || /^\/album\/[^/]+/i.test(global.location.pathname || '') || Boolean(global.__SHARED_FOLDER_ID__) || Boolean(global.__SHARED_ALBUM_BOOTSTRAP__);

            const brandLogoEl = document.querySelector('header .brand-logo, header .header-logo');
            if (!isSharedCustomerView && brandLogoEl) {
                const logoSource = studioLogo || DEFAULT_BRAND_LOGO;
                if (brandLogoEl.getAttribute('src') !== logoSource) brandLogoEl.src = logoSource;
                brandLogoEl.style.objectFit = studioLogo ? 'cover' : 'contain';
            }

            const brandEl = document.querySelector('header .brand, header .header-left');
            if (!isSharedCustomerView && brandEl) {
                const spanEl = brandEl.querySelector('span');
                if (spanEl) {
                    spanEl.textContent = studioName;
                } else {
                    const textNodes = Array.from(brandEl.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim());
                    if (textNodes.length) {
                        textNodes[textNodes.length - 1].textContent = `\n            ${studioName}\n        `;
                    }
                }
            }

            const initialsSingle = accountName.charAt(0).toUpperCase() || 'P';
            const userNameEl = document.getElementById('userNameText');
            const userEmailEl = document.getElementById('userEmailText');
            const greetNameEl = document.getElementById('greetingName');
            const greetEmailEl = document.getElementById('greetingEmail');
            if (userNameEl) userNameEl.textContent = isViewingOtherStudio ? `${accountName} (Admin)` : accountName;
            if (userEmailEl && accountEmail) userEmailEl.textContent = accountEmail;
            if (greetNameEl) greetNameEl.textContent = isViewingOtherStudio ? `${accountName} (Admin)` : accountName;
            if (greetEmailEl && accountEmail) greetEmailEl.textContent = accountEmail;
            ['userAvatar', 'accountAvatar'].forEach(id => {
                const av = document.getElementById(id);
                if (!av) return;
                av.textContent = accountLogo ? '' : initialsSingle;
                av.style.backgroundImage = accountLogo ? `url('${accountLogo}')` : '';
                av.style.backgroundSize = accountLogo ? 'cover' : '';
            });
            if (document.documentElement.classList.contains('pf-brand-loading')) {
                const showBrand = () => document.documentElement.classList.remove('pf-brand-loading');
                if (brandLogoEl?.decode) brandLogoEl.decode().then(showBrand, showBrand);
                else showBrand();
            }

            // Show clear non-intrusive exit banner inside <main> when Admin is inspecting another Studio
            const adminPath = /^\/admin(\.html|\/)?$/i.test(global.location.pathname);
            const existingBanner = document.getElementById('adminViewingStudioBanner');
            if (isViewingOtherStudio && !adminPath) {
                const mainTarget = document.querySelector('.setup-main, .dashboard-shell > main, main');
                if (mainTarget && !existingBanner) {
                    const banner = document.createElement('div');
                    banner.id = 'adminViewingStudioBanner';
                    banner.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:.75rem;flex-wrap:wrap;margin:0 0 1rem;padding:.65rem 1rem;border:1px solid rgba(185,165,138,.45);border-radius:12px;background:rgba(185,165,138,.12);font-size:.82rem;';
                    const safeName = studioName.replace(/</g, '&lt;');
                    const safeAdminEmail = accountEmail.replace(/</g, '&lt;');
                    banner.innerHTML = `
                        <span>🛡️ Đang xem không gian của <strong>${safeName}</strong> bằng tài khoản Admin (<strong>${safeAdminEmail}</strong>)</span>
                        <button type="button" id="adminExitStudioBtn" style="padding:.42rem .85rem;border:1px solid rgba(23,23,23,.2);border-radius:9px;background:#161310;color:#fff;font:inherit;font-size:.78rem;font-weight:700;cursor:pointer;">← Quay lại trang Admin</button>
                    `;
                    mainTarget.prepend(banner);
                    document.getElementById('adminExitStudioBtn')?.addEventListener('click', () => {
                        clearStudioImpersonation();
                        global.location.href = global.location.protocol === 'file:' ? 'admin.html' : '/admin';
                    });
                }
            } else if (existingBanner) {
                existingBanner.remove();
            }
            global.PicflowShell?.applyUnifiedShellClasses?.();
        }

        // Handle browser Back/Forward cache when returning to /admin so impersonation clears
        global.addEventListener('pageshow', event => {
            if (isAdminOrLoginPath()) {
                clearStudioImpersonation();
                if (event.persisted) syncStudioWorkspaceUI();
            }
        });

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => syncStudioWorkspaceUI());
        } else {
            syncStudioWorkspaceUI();
        }

    let lastSessionCheckAt = 0;
    async function checkActiveSession() {
        if (!cloudSessionUser || document.hidden) return;
        const now = Date.now();
        if (now - lastSessionCheckAt < 60000) return;
        lastSessionCheckAt = now;
        const reply = await fetchWorkspaceJson('/api/auth?action=me');
        if (reply.status === 401 || reply.status === 403) {
            cloudSessionUser = null;
            cloudSessionPromise = null;
            clearSessionUiCache();
            global.location.replace('/login');
        }
    }
    global.addEventListener('focus', checkActiveSession);
    document.addEventListener('visibilitychange', checkActiveSession);
    global.setInterval?.(checkActiveSession, 300000);

    global.PhotoSelectAPI = {
        CONFIG,
        isMockMode: () => resolvedMockMode,
        isCloudAlbumMode: () => resolvedMockMode && !isLocalPreview && CONFIG.mode !== 'mock',
        ensureBackendMode,
        getCloudConfig,
        saveCloudConfig,
        getPortfolioStudioSlug: () => workspaceSlug() || cloudSessionUser?.slug || '',
        saveInterfaceSettings: settings => saveAccountSetting('interface_settings_save',{settings}),
        getActiveCloudUrl,
        getActiveDriveApiKey,
        getDriveImageCandidates,
        getDriveOriginalDownloadUrl,
        getDriveProxyDownloadUrl,
        bindDriveImage,
        syncWorkspaceNow: () => isLocalPreview ? ensureWorkspaceSynced(loadMockState(), true) : Promise.resolve(),
        clearStudioImpersonation,
        syncStudioWorkspaceUI,
        compressLogoFile,
        encodeBase64Url,
        decodeBase64Url,
        sha256Hex,
        callJson,
        submitFormData,
        driveMeta,
        driveList,
        driveDownloadBlob
    };
})(window);
