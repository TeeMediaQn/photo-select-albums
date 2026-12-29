
        // CONFIG & STATE
        const ALBUM_NAMES_KEY = 'albumNames';
        const THEME_STORAGE_KEY = 'photoSelectTheme';
        const SETTINGS_STORAGE_KEY = 'photoSelectInterfaceSettings';
        const PHOTO_CACHE_PREFIX = 'photoList:v14:';
        const PHOTO_CACHE_TTL = 30 * 60 * 1000;
        const DRIVE_COVER_CACHE_PREFIX = 'driveCover:v2:';
        const DRIVE_COVER_CACHE_TTL = 24 * 60 * 60 * 1000;
        const ALBUM_META_BATCH_SIZE = 1;
        const ALBUM_META_YIELD_MS = 0;
        const DELETED_ALBUM_TTL = 7 * 24 * 60 * 60 * 1000;
        const CONFIG = {
            COPY_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbzCFPLM9KB95wXEnGlSoCtHv3JVHnBdUciKD7-kx6fmRkxPfG8S7WiJL4AptLUkwSl0/exec',
            DRIVE_FOLDER_ID: window.__SHARED_FOLDER_ID__ || '',
            ALBUM_NAME: 'Album Wedding 2026',
            OWNER_NAME: '',
            OWNER_LOGO: '',
            OWNER_PHONE: '',
            OWNER_SLUG: '',
            CURRENT_USER_ID: '',
            IS_SHARED_ALBUM: Boolean(window.__SHARED_FOLDER_ID__),
            SHARED_OWNER_USER_ID: Number(window.__SHARED_OWNER_USER_ID__ || 0),
            SHARED_ALBUM_ALLOW_SAVE: typeof window.__SHARED_ALBUM_ALLOW_SAVE__ === 'boolean' ? window.__SHARED_ALBUM_ALLOW_SAVE__ : true
        };

        function showDriveConfigError(message, error) {
            console.error('[Google Drive]', error || message);
            showToast(`❌ ${message}`);
        }

        const state = {
            photos: [],
            displayPhotos: [],
            selectedPhotos: new Set(),
            currentFilter: 'all',
            currentCategory: 'all',
            currentSort: 'default',
            searchQuery: '',
            currentLightboxIndex: 0,
            savedAlbums: [],
            deletedAlbums: [],
            savedAlbumPage: 1,
            savedAlbumPageSize: 6,
            commentCounts: {}
        };
        let albumMetadataRefreshToken = 0;
        let albumMetadataRefreshInFlight = false;
        let albumMetadataRefreshQueued = false;
        let albumCoverObserver = null;
        let albumCoverHydrating = new Set();
        let lightboxTouchStartX = 0;
        let lightboxTouchStartDistance = 0;
        let lightboxScale = 1;
        let lightboxTranslateX = 0;
        let lightboxTranslateY = 0;
        let lightboxPanStartX = 0;
        let lightboxPanStartY = 0;
        let lightboxMousePanning = false;
        let photoRenderVersion = 0;
        let quickFilterSourceHandle = null;
        let quickFilterDestinationHandle = null;
        let quickFilterRunId = 0;
        let sharedSelectionsReady = Promise.resolve();
        let adminChatConversationId = '';
        let adminChatPollTimer = null;
        let lastAdminChatMessageId = 0;
        let hasLoadedAdminChat = false;
        let adminChatTypingTimer = null;
        let allPhotoComments = null;
        let albumLoadVersion = 0;
        let sharedPermissionPollTimer = null;

        document.addEventListener('DOMContentLoaded', init);

        function normalizeSharedStudioName(rawName) {
            const cleaned = String(rawName || '').trim();
            return cleaned || 'PicFlow Studio';
        }

        function getStudioInitials(studioName) {
            const cleaned = String(studioName || '').trim();
            if (!cleaned) return 'PF';
            const words = cleaned.split(/[\s\-_·]+/).filter(Boolean);
            if (words.length >= 2) {
                const first = Array.from(words[0])[0] || '';
                const second = Array.from(words[1])[0] || '';
                const pair = (first + second).toUpperCase();
                if (pair) return pair;
            }
            const chars = Array.from(cleaned.replace(/[^0-9A-Za-zÀ-ỹ]/g, '')).slice(0, 2).join('').toUpperCase();
            return chars || 'PF';
        }

        function buildStudioMonogramDataUrl(studioName) {
            const initials = getStudioInitials(studioName)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><rect width="64" height="64" rx="16" fill="#181512"/><rect x="1.5" y="1.5" width="61" height="61" rx="14.5" fill="none" stroke="#E0BE72" stroke-opacity="0.72" stroke-width="2"/><text x="32" y="33.5" text-anchor="middle" dominant-baseline="central" fill="#F8E9C8" font-family="Georgia,'Times New Roman',serif" font-size="26" font-weight="700" letter-spacing="0.5">${initials}</text></svg>`;
            return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
        }

        function setDocumentFavicon(href) {
            if (!href) return;
            let iconLink = document.querySelector('link[rel="icon"]');
            if (!iconLink) {
                iconLink = document.createElement('link');
                iconLink.rel = 'icon';
                document.head.appendChild(iconLink);
            }
            if (href.startsWith('data:image/svg+xml') || /\.svg(\?|$)/i.test(href)) {
                iconLink.type = 'image/svg+xml';
            } else {
                iconLink.removeAttribute('type');
            }
            if (iconLink.getAttribute('href') !== href) {
                iconLink.href = href;
            }
        }

        function applySharedStudioBranding(brand = {}) {
            if (brand && typeof brand === 'object') {
                if (brand.name && String(brand.name).trim()) {
                    CONFIG.OWNER_NAME = normalizeSharedStudioName(brand.name);
                }
                if (typeof brand.logo === 'string') {
                    CONFIG.OWNER_LOGO = brand.logo.trim();
                }
                if (typeof brand.phone === 'string') {
                    CONFIG.OWNER_PHONE = brand.phone.trim();
                }
                if (typeof brand.slug === 'string') {
                    CONFIG.OWNER_SLUG = brand.slug.trim();
                }
                if (brand.albumName && String(brand.albumName).trim()) {
                    CONFIG.ALBUM_NAME = String(brand.albumName).trim();
                }
            }

            const brandName = normalizeSharedStudioName(CONFIG.OWNER_NAME);
            const customLogo = String(CONFIG.OWNER_LOGO || '').trim();
            const brandPhone = String(CONFIG.OWNER_PHONE || '').trim();
            const brandSlug = String(CONFIG.OWNER_SLUG || '').trim();
            const monogramUrl = buildStudioMonogramDataUrl(brandName);
            const effectiveLogo = customLogo || monogramUrl;

            const brandLink = document.querySelector('header .pf-brand, header .header-left');
            if (brandLink) {
                brandLink.setAttribute('aria-label', brandName);
                brandLink.title = brandName;
                if (!brandLink.dataset.guestBrandBound) {
                    brandLink.dataset.guestBrandBound = '1';
                    brandLink.addEventListener('click', (event) => {
                        const q = new URLSearchParams(window.location.search);
                        const isShared = CONFIG.IS_SHARED_ALBUM || q.has('share') || q.has('a') || q.has('s') || /^\/album\/[^/]+/i.test(window.location.pathname || '') || Boolean(window.__SHARED_ALBUM_BOOTSTRAP__);
                        if (!isShared) return;
                        event.preventDefault();
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                    });
                }
                const logoEl = brandLink.querySelector('.pf-brand-logo, .header-logo');
                if (logoEl) {
                    logoEl.alt = brandName;
                    logoEl.onerror = () => {
                        if (logoEl.src !== monogramUrl) {
                            logoEl.src = monogramUrl;
                            logoEl.style.objectFit = 'contain';
                        }
                    };
                    if (logoEl.getAttribute('src') !== effectiveLogo) {
                        logoEl.src = effectiveLogo;
                    }
                    logoEl.style.objectFit = customLogo ? 'cover' : 'contain';
                }
                const nameEl = brandLink.querySelector('.pf-studio-name');
                if (nameEl) {
                    nameEl.textContent = brandName;
                }
            }

            const studioPill = document.getElementById('guestHeroStudioPill');
            if (studioPill) {
                studioPill.replaceChildren();
                const pillLogo = document.createElement('img');
                pillLogo.className = 'guest-hero-studio-logo';
                pillLogo.src = effectiveLogo;
                pillLogo.alt = '';
                pillLogo.decoding = 'async';
                pillLogo.onerror = () => {
                    if (pillLogo.src !== monogramUrl) pillLogo.src = monogramUrl;
                };
                const pillName = document.createElement('span');
                pillName.className = 'guest-hero-studio-name';
                pillName.textContent = brandName;
                const pillSep = document.createElement('span');
                pillSep.className = 'guest-hero-studio-sep';
                pillSep.setAttribute('aria-hidden', 'true');
                pillSep.textContent = '·';
                const pillTag = document.createElement('span');
                pillTag.className = 'guest-hero-studio-tag';
                pillTag.textContent = 'GALLERY';
                studioPill.append(pillLogo, pillName, pillSep, pillTag);
            }

            const topbarLeft = document.querySelector('.guest-hero-topbar-left');
            if (topbarLeft) {
                let phoneLink = document.getElementById('guestHeroStudioPhone');
                const telHref = brandPhone.replace(/[^+\d]/g, '');
                if (brandPhone && telHref) {
                    if (!phoneLink) {
                        phoneLink = document.createElement('a');
                        phoneLink.id = 'guestHeroStudioPhone';
                        phoneLink.className = 'guest-hero-studio-phone';
                        topbarLeft.appendChild(phoneLink);
                    }
                    phoneLink.href = `tel:${telHref}`;
                    phoneLink.textContent = `☎ ${brandPhone}`;
                    phoneLink.title = `Liên hệ ${brandName}`;
                } else if (phoneLink) {
                    phoneLink.remove();
                }
            }

            const backPortfolioBtn = document.getElementById('guestBackPortfolioBtn');
            if (backPortfolioBtn) {
                const portfolioBase = window.location.protocol === 'file:' ? 'portfolio.html' : 'portfolio';
                if (brandSlug) {
                    backPortfolioBtn.href = `${portfolioBase}?studio=${encodeURIComponent(brandSlug)}`;
                    backPortfolioBtn.textContent = `← Portfolio ${brandName}`;
                    backPortfolioBtn.title = `Xem Portfolio của ${brandName}`;
                    backPortfolioBtn.hidden = false;
                } else {
                    backPortfolioBtn.hidden = true;
                }
            }

            const displayAlbum = String(CONFIG.ALBUM_NAME || '').trim();
            document.title = displayAlbum ? `${displayAlbum} — ${brandName}` : `${brandName} — Gallery ảnh`;
            setDocumentFavicon(effectiveLogo);
            window.PhotoSelectFooter?.setStudioBrand?.({ name: brandName, phone: brandPhone });

            const gateLogo = document.getElementById('staticShareGateLogo');
            if (gateLogo) {
                gateLogo.src = effectiveLogo;
                gateLogo.alt = brandName;
                gateLogo.style.objectFit = customLogo ? 'cover' : 'contain';
            }
            const gateStudio = document.getElementById('staticShareGateStudio');
            if (gateStudio) gateStudio.textContent = brandName;
            const gateAlbum = document.getElementById('staticShareGateAlbum');
            if (gateAlbum && displayAlbum) gateAlbum.textContent = displayAlbum;

            document.body.classList.remove('guest-brand-pending');
        }

        async function resolveStaticShareToken() {
            if (CONFIG.DRIVE_FOLDER_ID || !window.PhotoSelectAPI) return;
            const searchParams = new URLSearchParams(window.location.search);
            const slugParam = (searchParams.get('a') || searchParams.get('s') || '').trim();
            const shareParam = searchParams.get('share') || '';
            const bootstrap = window.__SHARED_ALBUM_BOOTSTRAP__ && typeof window.__SHARED_ALBUM_BOOTSTRAP__ === 'object'
                ? window.__SHARED_ALBUM_BOOTSTRAP__
                : null;
            let payload = null;
            let unlockSeed = '';

            if (bootstrap && bootstrap.f) {
                payload = bootstrap;
                unlockSeed = `key:${String(bootstrap.p || bootstrap.f).slice(0, 32)}`;
            } else if (slugParam) {
                try {
                    const { ok, result } = await window.PhotoSelectAPI.callJson({
                        action: 'resolve_share_slug',
                        slug: slugParam
                    });
                    if (ok && result?.success && result.share?.folder_id) {
                        payload = {
                            f: result.share.folder_id,
                            n: result.share.album_name || 'Album ảnh',
                            a: result.share.allow_save,
                            o: result.share.owner_name || 'PicFlow Studio',
                            ph: result.share.owner_phone || '',
                            ss: result.share.owner_slug || '',
                            l: result.share.owner_logo || '',
                            ch: result.share.access_code_hash || ''
                        };
                        unlockSeed = `slug:${slugParam}`;
                    }
                } catch {}
            } else if (shareParam.startsWith('v1.')) {
                payload = window.PhotoSelectAPI.decodeBase64Url(shareParam);
                unlockSeed = shareParam.slice(0, 32);
            }

            if (!payload || !payload.f) {
                document.body.classList.remove('guest-brand-pending');
                return;
            }

            CONFIG.ALBUM_NAME = String(payload.n || 'Album ảnh');
            CONFIG.OWNER_NAME = normalizeSharedStudioName(payload.o);
            CONFIG.OWNER_LOGO = String(payload.l || '').trim();
            CONFIG.OWNER_PHONE = String(payload.ph || '').trim();
            CONFIG.OWNER_SLUG = String(payload.ss || '').trim();
            applySharedStudioBranding();

            if (payload.ch) {
                const unlockKey = `photoSelectShareUnlocked:${unlockSeed}`;
                if (sessionStorage.getItem(unlockKey) !== payload.ch) {
                    const gateStudioName = normalizeSharedStudioName(CONFIG.OWNER_NAME);
                    const gateLogoUrl = CONFIG.OWNER_LOGO || buildStudioMonogramDataUrl(gateStudioName);
                    const gate = document.createElement('div');
                    gate.id = 'staticShareGateOverlay';
                    gate.className = 'guest-share-gate-overlay';

                    const form = document.createElement('form');
                    form.className = 'guest-share-gate-card';

                    const brandRow = document.createElement('div');
                    brandRow.className = 'guest-share-gate-brand';
                    const logoImg = document.createElement('img');
                    logoImg.id = 'staticShareGateLogo';
                    logoImg.className = 'guest-share-gate-logo';
                    logoImg.src = gateLogoUrl;
                    logoImg.alt = gateStudioName;
                    logoImg.style.objectFit = CONFIG.OWNER_LOGO ? 'cover' : 'contain';
                    const studioMeta = document.createElement('div');
                    studioMeta.className = 'guest-share-gate-studio-meta';
                    const studioLabel = document.createElement('span');
                    studioLabel.className = 'guest-share-gate-eyebrow';
                    studioLabel.textContent = 'GALLERY RIÊNG TƯ';
                    const studioTitle = document.createElement('strong');
                    studioTitle.id = 'staticShareGateStudio';
                    studioTitle.textContent = gateStudioName;
                    studioMeta.append(studioLabel, studioTitle);
                    brandRow.append(logoImg, studioMeta);

                    const heading = document.createElement('h2');
                    heading.className = 'guest-share-gate-title';
                    heading.textContent = 'Album được bảo vệ';

                    const desc = document.createElement('p');
                    desc.className = 'guest-share-gate-desc';
                    const albumStrong = document.createElement('strong');
                    albumStrong.id = 'staticShareGateAlbum';
                    albumStrong.textContent = CONFIG.ALBUM_NAME;
                    desc.append('Vui lòng nhập mã bảo mật để xem album ', albumStrong, '.');

                    const codeInput = document.createElement('input');
                    codeInput.id = 'staticShareCodeInput';
                    codeInput.className = 'guest-share-gate-input';
                    codeInput.type = 'password';
                    codeInput.placeholder = 'Nhập mã bảo mật...';
                    codeInput.required = true;
                    codeInput.autofocus = true;

                    const submitBtn = document.createElement('button');
                    submitBtn.className = 'guest-share-gate-submit';
                    submitBtn.type = 'submit';
                    submitBtn.textContent = 'Mở album';

                    const errText = document.createElement('p');
                    errText.id = 'staticShareGateErr';
                    errText.className = 'guest-share-gate-err';

                    form.append(brandRow, heading, desc, codeInput, submitBtn, errText);
                    gate.appendChild(form);
                    document.body.appendChild(gate);

                    if (shareParam) {
                        window.PhotoSelectAPI.callJson({
                            action: 'get_share_permission',
                            share_token: shareParam,
                            share_slug: slugParam
                        }).then(({ ok, result }) => {
                            if (!ok || !result?.success) return;
                            if (result.album_name) CONFIG.ALBUM_NAME = String(result.album_name).trim();
                            if (result.studio && typeof result.studio === 'object') {
                                applySharedStudioBranding({
                                    name: result.studio.name,
                                    logo: result.studio.logo,
                                    phone: result.studio.phone,
                                    slug: result.studio.slug,
                                    albumName: CONFIG.ALBUM_NAME
                                });
                            }
                        }).catch(() => {});
                    }

                    await new Promise(resolve => {
                        form.addEventListener('submit', async event => {
                            event.preventDefault();
                            const input = codeInput.value.trim();
                            const hash = await window.PhotoSelectAPI.sha256Hex(input);
                            if (hash === payload.ch) {
                                sessionStorage.setItem(unlockKey, payload.ch);
                                gate.remove();
                                resolve();
                            } else {
                                errText.textContent = 'Mã bảo mật không chính xác.';
                            }
                        });
                    });
                }
            }

            CONFIG.DRIVE_FOLDER_ID = String(payload.f);
            CONFIG.IS_SHARED_ALBUM = true;
            CONFIG.SHARED_OWNER_USER_ID = 1;
            CONFIG.SHARED_ALBUM_ALLOW_SAVE = Boolean(payload.a);
            window.__SHARED_FOLDER_ID__ = CONFIG.DRIVE_FOLDER_ID;
            window.__SHARED_OWNER_USER_ID__ = 1;
            window.__SHARED_ALBUM_ALLOW_SAVE__ = CONFIG.SHARED_ALBUM_ALLOW_SAVE;
            applySharedStudioBranding();
            setActiveAlbumName(CONFIG.ALBUM_NAME);
        }

        async function init() {
    await resolveStaticShareToken();
    const urlParams = new URLSearchParams(window.location.search);
    const loginPath = window.location.protocol === 'file:' ? 'login.html' : 'login';
    const portfolioPath = window.location.protocol === 'file:' ? 'portfolio.html' : 'portfolio';
    if (urlParams.get('logout') === '1') {
        try {
            await fetch('photowedding/app.php', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'logout' })
            });
        } catch {}
        window.__APP_USER__ = { id: 0, name: '', email: '', phone: '' };
        window.location.replace(loginPath);
        return;
    }

    const storedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    const settings = getInterfaceSettings();
    const initialTheme = settings.theme || (storedTheme === 'dark' ? 'dark' : 'sage');
    applyTheme(initialTheme === 'dark' ? 'dark' : 'sage');
    applyInterfaceSettings();

    await restoreUserSession();

    const requestedFolderId = urlParams.get('folder') || '';
    const hasShareParam = urlParams.has('share') || urlParams.has('a') || urlParams.has('s') || /^\/album\/[^/]+/i.test(window.location.pathname || '') || Boolean(window.__SHARED_ALBUM_BOOTSTRAP__) || Boolean(window.__SHARED_ALBUM_INVALID__);
    const isGuestOrFolderMode = CONFIG.IS_SHARED_ALBUM || Boolean(requestedFolderId) || hasShareParam;
    const isLoggedIn = Boolean((window.__APP_USER__ || {}).id);

    if (!isGuestOrFolderMode && !isLoggedIn) {
        window.location.replace(loginPath);
        return;
    }

    if (requestedFolderId && !isLoggedIn && !CONFIG.IS_SHARED_ALBUM) {
        window.location.replace(`${loginPath}?to=${encodeURIComponent(`./${window.location.search}`)}`);
        return;
    }

    if (hasShareParam && !CONFIG.DRIVE_FOLDER_ID) {
        document.body.classList.remove('studio-auth-pending');
        document.body.classList.add('customer-view', 'guest-shared-view');
        const loadingEl = document.getElementById('loadingText');
        const toolbarEl = document.getElementById('toolbar');
        const statsEl = document.getElementById('statistics');
        const gridEl = document.getElementById('photoGrid');
        const emptyEl = document.getElementById('emptyState');
        if (loadingEl) loadingEl.style.display = 'none';
        if (toolbarEl) toolbarEl.style.display = 'none';
        if (statsEl) statsEl.style.display = 'none';
        if (gridEl) gridEl.style.display = 'none';
        if (emptyEl) {
            emptyEl.style.display = 'block';
            emptyEl.innerHTML = `
                <div style="max-width:560px;margin:2.5rem auto;padding:2.2rem 1.6rem;text-align:center;border-radius:18px;background:var(--surface-soft,rgba(0,0,0,0.03));border:1.5px dashed var(--border,#ccc);">
                    <div style="font-size:2.4rem;margin-bottom:.7rem;">🔗⚠️</div>
                    <h3 style="margin:0 0 .6rem;font-size:1.2rem;">Liên kết album không hợp lệ hoặc đã hết hạn</h3>
                    <p style="margin:0;font-size:.92rem;line-height:1.65;opacity:.85;">Đường dẫn chia sẻ này không còn dữ liệu hoặc chưa được đồng bộ. Vui lòng nhờ Studio tạo và gửi lại link chia sẻ mới.</p>
                </div>
            `;
        }
        return;
    }

    document.body.classList.remove('studio-auth-pending');
    document.body.classList.toggle(
        'customer-view',
        isGuestOrFolderMode
    );
    document.body.classList.toggle(
        'studio-home-view',
        !isGuestOrFolderMode
    );

    setupAuthEventListeners();
    setupEventListeners();

    const backPortfolioBtn = document.getElementById('guestBackPortfolioBtn');
    if (backPortfolioBtn) {
        const brandName = normalizeSharedStudioName(CONFIG.OWNER_NAME);
        const brandSlug = String(CONFIG.OWNER_SLUG || '').trim();
        if (brandSlug) {
            backPortfolioBtn.href = `${portfolioPath}?studio=${encodeURIComponent(brandSlug)}`;
            backPortfolioBtn.textContent = `← Portfolio ${brandName}`;
            backPortfolioBtn.title = `Xem Portfolio của ${brandName}`;
            backPortfolioBtn.hidden = false;
        } else {
            backPortfolioBtn.hidden = true;
        }
    }

    document.body.classList.toggle(
        'guest-shared-view',
        isGuestSharedView()
    );

    updateGuestPermissionStatus();
    const guestIdentityBar = document.getElementById('guestSelectionIdentityBar');
    const guestNameInput = document.getElementById('guestNameInput');
    if (guestIdentityBar && guestNameInput && CONFIG.IS_SHARED_ALBUM) {
        guestIdentityBar.style.display = 'flex';
        guestNameInput.value = localStorage.getItem('photoSelectGuestName') || '';
        guestNameInput.addEventListener('input', () => {
            localStorage.setItem('photoSelectGuestName', guestNameInput.value.trim());
        });
    }

    setScreenshotProtection(
        !getCurrentAlbumPermission()
    );
    updateLightboxDownloadAvailability();

    startSharedPermissionPolling();

    // =====================================================
    // KIỂM TRA LẠI QUYỀN KHI TRANG ĐƯỢC MỞ LẠI / BACK / FORWARD
    // =====================================================
    window.addEventListener('pageshow', function(event) {
        if (event.persisted) {
            refreshSharedPermission();
        }
    });

    // =====================================================
    // KIỂM TRA LẠI QUYỀN KHI QUAY LẠI TAB
    // =====================================================
    document.addEventListener('visibilitychange', function() {
        if (document.visibilityState === 'visible') {
            refreshSharedPermission();
        }
    });

    initializeUserProfile();
    window.setInterval(() => {
        if (!document.hidden) loadUserNotifications();
    }, 180000);

    updateAlbumVisibility();

    renderSavedAlbums();

    if (requestedFolderId && (window.__APP_USER__ || {}).id && /^[a-zA-Z0-9_-]+$/.test(requestedFolderId)) {
        CONFIG.DRIVE_FOLDER_ID = requestedFolderId;
        document.getElementById('folderId').value = requestedFolderId;
        loadPhotos();
    }

    if ((window.__APP_USER__ || {}).id) {
        loadUserAlbums();
        if (!isGuestOrFolderMode) {
            window.__SELECTPHOTO_STUDIO_HOME_READY__ = window.__APP_USER__;
            window.dispatchEvent(new CustomEvent('selectphoto:studio-home-ready', { detail: window.__APP_USER__ }));
        }
    }

    const googleLoginParams = new URLSearchParams(window.location.search);
    if (googleLoginParams.get('google_login') === 'success') {
        window.history.replaceState({}, document.title, window.location.pathname);
    } else if (googleLoginParams.get('google_login') === 'error') {
        showToast(`❌ ${googleLoginParams.get('message') || 'Đăng nhập Google không thành công.'}`);
        window.history.replaceState({}, document.title, window.location.pathname);
    }

    if (
        CONFIG.IS_SHARED_ALBUM &&
        CONFIG.DRIVE_FOLDER_ID
    ) {
        document.getElementById('folderId').value =
            CONFIG.DRIVE_FOLDER_ID;

        loadPhotos();
    }
}

        async function restoreUserSession() {
            if ((window.__APP_USER__ || {}).id) return;
            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'session_state' })
                });
                const result = await response.json();
                if (result.success && result.user) {
                    window.__APP_USER__ = result.user;
                    updateUserProfile(result.user);
                }
            } catch (error) {
                console.warn('Không thể khôi phục phiên đăng nhập.', error);
            }
        }

        function setupAuthEventListeners() {
            document.getElementById('loginBtnHeader')?.addEventListener('click', () => {
                openAuthModal('login');
            });
            document.getElementById('authClose').addEventListener('click', closeAuthModal);
            document.getElementById('authModal').addEventListener('click', (event) => {
                if (event.target.id === 'authModal') closeAuthModal();
            });
            document.querySelectorAll('[data-auth-tab]').forEach(tab => tab.addEventListener('click', () => switchAuthTab(tab.dataset.authTab)));
            document.querySelectorAll('[data-auth-form]').forEach(form => form.addEventListener('submit', submitAuthForm));
            document.getElementById('authModal').addEventListener('keydown', (event) => {
                handleModalTabNavigation(event, document.getElementById('authModal'));
            });
        }

        function setupEventListeners() {
            window.addEventListener('storage', (event) => {
                if (event.key !== SETTINGS_STORAGE_KEY) return;
                const settings = getInterfaceSettings();
                applyTheme(settings.theme === 'dark' ? 'dark' : 'sage');
                const status = document.getElementById('settingsThemeStatus');
                if (status && document.getElementById('settingsModal').classList.contains('active')) {
                    status.textContent = `Đã đồng bộ giao diện ${settings.theme === 'dark' ? 'tối' : 'sáng'}.`;
                }
            });
            document.getElementById('userPanel').addEventListener('click', toggleAccountMenu);
            document.getElementById('profileInfoBtn').addEventListener('click', (event) => {
                event.stopPropagation();
                if (!(window.__APP_USER__ || {}).id) {
                    openAuthModal('login');
                    return;
                }
                openProfileModal();
            });
            document.getElementById('changePasswordBtn').addEventListener('click', openPasswordModal);
            document.getElementById('settingsBtn').addEventListener('click', (event) => {
                event.stopPropagation();
                openSettingsModal();
            });
            document.getElementById('securityBtn').addEventListener('click', (event) => {
                event.stopPropagation();
                document.getElementById('userPanel').classList.remove('open');
            });
            document.getElementById('activityHistoryBtn').addEventListener('click', (event) => {
                event.stopPropagation();
                document.getElementById('userPanel').classList.remove('open');
            });
            document.getElementById('logoutBtn').addEventListener('click', logoutUser);
            document.getElementById('profileClose').addEventListener('click', closeProfileModal);
            document.getElementById('profileCancelBtn').addEventListener('click', closeProfileModal);
            document.getElementById('profileSaveBtn').addEventListener('click', saveProfilePhone);
            document.getElementById('setupBrandProfileBtn')?.addEventListener('click', openProfileModal);
            document.getElementById('profileLogoUploadBtn')?.addEventListener('click', () => {
                document.getElementById('profileLogoFileInput')?.click();
            });
            document.getElementById('profileLogoResetBtn')?.addEventListener('click', () => {
                const hiddenVal = document.getElementById('profileLogoValue');
                const preview = document.getElementById('profileLogoPreview');
                const msg = document.getElementById('profileMessage');
                if (hiddenVal) hiddenVal.value = '';
                if (preview) {
                    preview.src = 'photowedding/logo/picflowpro-monogram.svg';
                    preview.style.objectFit = 'contain';
                }
                if (msg) msg.textContent = 'Đã chọn logo mặc định. Bấm "Lưu thông tin Studio" để áp dụng.';
            });
            document.getElementById('profileLogoFileInput')?.addEventListener('change', async (e) => {
                const file = e.target.files?.[0];
                const hiddenVal = document.getElementById('profileLogoValue');
                const preview = document.getElementById('profileLogoPreview');
                const msg = document.getElementById('profileMessage');
                if (!file || !hiddenVal || !preview) return;
                try {
                    const api = window.PhotoSelectAPI;
                    const dataUrl = api?.compressLogoFile
                        ? await api.compressLogoFile(file, 256)
                        : await new Promise((res, rej) => {
                            const r = new FileReader();
                            r.onload = () => res(String(r.result || ''));
                            r.onerror = () => rej(new Error('Không thể đọc ảnh.'));
                            r.readAsDataURL(file);
                        });
                    hiddenVal.value = dataUrl;
                    preview.src = dataUrl;
                    preview.style.objectFit = 'cover';
                    if (msg) msg.textContent = 'Đã tải ảnh logo xem trước. Bấm "Lưu thông tin Studio" để lưu.';
                } catch (err) {
                    if (msg) msg.textContent = err?.message || 'Không thể xử lý tệp logo.';
                } finally {
                    e.target.value = '';
                }
            });
            document.getElementById('notificationBtn').addEventListener('click', openNotificationModal);
            document.getElementById('notificationClose').addEventListener('click', closeNotificationModal);
            document.getElementById('passwordClose').addEventListener('click', closePasswordModal);
            document.getElementById('passwordForm').addEventListener('submit', submitPasswordForm);
            document.getElementById('settingsClose').addEventListener('click', closeSettingsModal);
            document.getElementById('settingsModal').addEventListener('click', (event) => {
                const themeButton = event.target.closest('[data-settings-theme]');
                if (themeButton) selectInterfaceTheme(themeButton.dataset.settingsTheme);
            });
            document.getElementById('settingsModal').addEventListener('click', (event) => {
                if (event.target.id === 'settingsModal') closeSettingsModal();
            });
            document.getElementById('passwordModal').addEventListener('keydown', (event) => {
                handleModalTabNavigation(event, document.getElementById('passwordModal'));
            });
            document.getElementById('shareLinkBtn')?.addEventListener('click', shareAlbum);
            document.getElementById('shareClose').addEventListener('click', closeShareModal);
            document.getElementById('copyShareUrlBtn').addEventListener('click', copyShareUrl);
            document.getElementById('shareWithoutCodeBtn').addEventListener('click', () => createShareLink(''));
            document.getElementById('shareWithCodeBtn').addEventListener('click', showProtectedShareForm);
            document.getElementById('createProtectedShareBtn').addEventListener('click', () => {
                createShareLink(document.getElementById('shareAccessCode').value.trim());
            });
            document.addEventListener('keydown', (event) => {
                const isGuestBlocked = isGuestSharedView() && !getCurrentAlbumPermission();
                const isScreenshotShortcut = event.key === 'PrintScreen'
                    || event.code === 'PrintScreen'
                    || (event.ctrlKey && event.key.toLowerCase() === 'p')
                    || (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 's')
                    || (event.metaKey && event.shiftKey && ['3', '4', '5'].includes(event.key));
                if (isGuestBlocked && isScreenshotShortcut) {
                    event.preventDefault();
                    event.stopPropagation();
                    setScreenshotProtection(true);
                    showToast('⚠️ Chủ album đang tắt quyền lưu ảnh và chụp màn hình.');
                }
            });
            window.addEventListener('blur', () => {
                if (isGuestSharedView() && !getCurrentAlbumPermission()) setScreenshotProtection(true);
            });
            window.addEventListener('focus', () => {
                if (getCurrentAlbumPermission()) setScreenshotProtection(false);
            });
            document.addEventListener('visibilitychange', () => {
                if (document.hidden && isGuestSharedView() && !getCurrentAlbumPermission()) {
                    setScreenshotProtection(true);
                } else if (!document.hidden && getCurrentAlbumPermission()) {
                    setScreenshotProtection(false);
                }
            });
            document.addEventListener('contextmenu', (event) => {
                if (isGuestSharedView() && !getCurrentAlbumPermission() && event.target instanceof Element && event.target.closest('img')) {
                    event.preventDefault();
                }
            });
            document.addEventListener('dragstart', (event) => {
                if (isGuestSharedView() && !getCurrentAlbumPermission() && event.target instanceof Element && event.target.closest('img')) {
                    event.preventDefault();
                }
            });
            document.getElementById('searchInput').addEventListener('input', handleSearch);
            document.getElementById('clearSearchBtn')?.addEventListener('click', () => {
                const input = document.getElementById('searchInput');
                if (input) input.value = '';
                state.searchQuery = '';
                const clearBtn = document.getElementById('clearSearchBtn');
                if (clearBtn) clearBtn.hidden = true;
                applyFilters();
                input?.focus();
            });
            document.getElementById('resetAllFiltersBtn')?.addEventListener('click', () => {
                resetAllPhotoFilters();
            });
            document.getElementById('confirmGuestSelectionBtn')?.addEventListener('click', confirmGuestSelectionSubmission);
            document.getElementById('categorySelect').addEventListener('change', event => {
                setCategoryFilter(event.target.value);
            });
            document.getElementById('sortSelect').addEventListener('change', handleSort);
            document.getElementById('toolbarExportBtn').addEventListener('click', () => {
                if (!ensureAlbumAllowsSave('xuất file')) return;
                document.getElementById('exportModal').classList.add('active');
                updateExportPreview();
            });
            document.getElementById('mobileDownloadNoticeClose').addEventListener('click', () => {
                document.getElementById('mobileDownloadNoticeModal').classList.remove('active');
            });
            document.getElementById('mobileDownloadNoticeTopClose')?.addEventListener('click', () => {
                document.getElementById('mobileDownloadNoticeModal').classList.remove('active');
            });
            document.getElementById('exportClose')?.addEventListener('click', () => document.getElementById('exportModal').classList.remove('active'));
            document.getElementById('exportCancel').addEventListener('click', () => document.getElementById('exportModal').classList.remove('active'));
            document.getElementById('exportCopyBtn').addEventListener('click', copyExport);
            document.getElementById('exportDownloadBtn').addEventListener('click', downloadExport);
            document.getElementById('exportModal').addEventListener('input', updateExportPreview);
            document.getElementById('exportModal').addEventListener('change', event => {
                if (event.target.id === 'exportSeparator') {
                    const customSeparator = document.getElementById('exportCustomSeparator');
                    customSeparator.hidden = event.target.value !== 'custom';
                    if (!customSeparator.hidden) customSeparator.focus();
                }
                updateExportPreview();
            });
            document.getElementById('toolbarZipBtn').addEventListener('click', openZipSetup);
            document.getElementById('drivePermissionGuideBtn').addEventListener('click', () => document.getElementById('drivePermissionGuideModal').classList.add('active'));
            document.getElementById('drivePermissionGuideClose').addEventListener('click', closeDrivePermissionGuide);
            document.getElementById('drivePermissionGuideDone').addEventListener('click', closeDrivePermissionGuide);
            document.getElementById('toolbarCopyBtn').addEventListener('click', openQuickFilter);
            document.getElementById('quickFilterTxtBtn')?.addEventListener('click', () => document.getElementById('quickFilterTxtInput')?.click());
            document.getElementById('quickFilterTxtInput')?.addEventListener('change', async event => {
                const file = event.target.files?.[0];
                if (file) {
                    const text = await file.text();
                    const area = document.getElementById('quickFilterTxtArea');
                    const nameEl = document.getElementById('quickFilterTxtName');
                    const subInput = document.getElementById('quickFilterSubfolderName');
                    if (area) area.value = text;
                    if (nameEl) nameEl.textContent = file.name;
                    if (subInput && (!subInput.value.trim() || subInput.value.trim() === 'Anh_Da_Chon')) {
                        const stem = String(file.name || '').replace(/\.[^.]+$/, '').replace(/-danh-sach-anh$/i, '');
                        subInput.value = window.PhotoSelectLocalFilter?.sanitizeFolderName(`${stem}_Da_Chon`, 'Anh_Da_Chon') || 'Anh_Da_Chon';
                    }
                }
                event.target.value = '';
            });
            document.getElementById('quickFilterAutoSubfolder')?.addEventListener('change', syncHomeQuickFilterSubfolderUI);
            document.getElementById('quickFilterSourceBtn').addEventListener('click', chooseQuickFilterSource);
            document.getElementById('quickFilterDestinationBtn').addEventListener('click', chooseQuickFilterDestination);
            document.getElementById('quickFilterCancel').addEventListener('click', closeQuickFilter);
            document.getElementById('quickFilterStart').addEventListener('click', startQuickFilter);
            document.getElementById('zipSetupClose')?.addEventListener('click', closeZipSetup);
            document.getElementById('zipSetupCancel').addEventListener('click', closeZipSetup);
            document.getElementById('zipSetupStart').addEventListener('click', startZipDownload);
            document.getElementById('albumFolderDownloadClose')?.addEventListener('click', closeAlbumFolderDownloadChooser);
            document.getElementById('albumFolderDownloadCancel').addEventListener('click', closeAlbumFolderDownloadChooser);
            document.getElementById('albumFolderDownloadStart').addEventListener('click', startAlbumFolderDownload);
            document.getElementById('zipProgressClose')?.addEventListener('click', handleZipModalDismiss);
            document.getElementById('zipProgressCloseBtn')?.addEventListener('click', closeZipProgressModal);
            document.getElementById('zipProgressMinimizeBtn')?.addEventListener('click', minimizeZipProgressToBackground);
            document.getElementById('zipProgressModal')?.addEventListener('click', event => {
                if (event.target.id === 'zipProgressModal') handleZipModalDismiss();
            });
            document.getElementById('zipDockExpandBtn')?.addEventListener('click', event => {
                event.stopPropagation();
                expandZipProgressFromBackground();
            });
            document.getElementById('zipDockCancelBtn')?.addEventListener('click', event => {
                event.stopPropagation();
                closeZipProgressModal();
            });
            document.getElementById('zipBackgroundDock')?.addEventListener('click', expandZipProgressFromBackground);
            window.addEventListener('beforeunload', event => {
                if (!zipDownloadInProgress && !mobileBatchState?.active) return;
                event.preventDefault();
                event.returnValue = '';
            });
            document.getElementById('mobileBatchCloseX')?.addEventListener('click', closeMobileBatchDownloadModal);
            document.getElementById('mobileBatchSecondaryBtn')?.addEventListener('click', handleMobileBatchSecondaryAction);
            document.getElementById('mobileBatchPrimaryBtn')?.addEventListener('click', handleMobileBatchPrimaryAction);
            document.getElementById('mobileBatchDownloadModal')?.addEventListener('click', event => {
                if (event.target.id === 'mobileBatchDownloadModal' && !mobileBatchState?.busy) {
                    closeMobileBatchDownloadModal();
                }
            });
            document.getElementById('downloadConfirmClose')?.addEventListener('click', closeDownloadConfirmModal);
            document.getElementById('downloadConfirmCancelBtn')?.addEventListener('click', closeDownloadConfirmModal);
            document.getElementById('downloadConfirmProceedBtn')?.addEventListener('click', proceedConfirmedDownload);
            document.getElementById('downloadConfirmModal')?.addEventListener('click', event => {
                if (event.target.id === 'downloadConfirmModal') closeDownloadConfirmModal();
            });
            document.getElementById('zipSetupModal')?.addEventListener('click', event => {
                if (event.target.id === 'zipSetupModal') closeZipSetup();
            });
            document.getElementById('albumFolderDownloadModal')?.addEventListener('click', event => {
                if (event.target.id === 'albumFolderDownloadModal') closeAlbumFolderDownloadChooser();
            });
            document.getElementById('mobileDownloadNoticeModal')?.addEventListener('click', event => {
                if (event.target.id === 'mobileDownloadNoticeModal') event.currentTarget.classList.remove('active');
            });
            document.getElementById('albumFolderSelectAll').addEventListener('change', event => {
                document.querySelectorAll('#albumFolderList input[type="checkbox"]').forEach(input => {
                    input.checked = event.currentTarget.checked;
                });
                event.currentTarget.indeterminate = false;
            });
            document.getElementById('albumFolderList').addEventListener('change', syncAlbumFolderSelectAll);
            
            document.getElementById('pageTopBtn').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
            document.getElementById('pageMiddleBtn').addEventListener('click', () => window.scrollTo({ top: Math.max(0, (document.documentElement.scrollHeight - window.innerHeight) / 2), behavior: 'smooth' }));
            document.getElementById('pageBottomBtn').addEventListener('click', () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }));
            const commentStatBtn = document.getElementById('commentStatBtn');
            commentStatBtn.addEventListener('click', toggleCommentSummary);
            commentStatBtn.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    toggleCommentSummary();
                }
            });

            document.querySelectorAll('.filter-btn, .stat-item').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    if (e.currentTarget.id === 'commentStatBtn') return;
                    const filter = e.currentTarget.dataset.filter;
                    state.currentFilter = filter;
                    document.querySelectorAll('.filter-btn').forEach(b => b.classList.toggle('active', b.dataset.filter === filter));
                    document.querySelectorAll('.stat-item').forEach(b => b.classList.toggle('active', b.dataset.filter === filter));
                    applyFilters();
                });
            });

            document.getElementById('lightboxClose').addEventListener('click', () => document.getElementById('lightbox').classList.remove('active'));
            document.getElementById('lightboxPrev').addEventListener('click', () => changeLightboxPhoto(-1));
            document.getElementById('lightboxNext').addEventListener('click', () => changeLightboxPhoto(1));
            document.getElementById('lightboxDownloadToggle').addEventListener('click', event => {
                event.stopPropagation();
                downloadCurrentLightboxPhoto();
            });
            document.getElementById('guestDownloadSelectedBtn')?.addEventListener('click', downloadGuestSelectedPhotos);
            document.getElementById('guestDownloadAllBtn')?.addEventListener('click', downloadSharedAlbum);
            document.addEventListener('keydown', (event) => {
                const confirmModal = document.getElementById('downloadConfirmModal');
                if (confirmModal && confirmModal.classList.contains('active')) {
                    if (event.key === 'Escape') {
                        event.preventDefault();
                        closeDownloadConfirmModal();
                    }
                    return;
                }
                const lightbox = document.getElementById('lightbox');
                const target = event.target;
                const isTyping = target instanceof HTMLInputElement
                    || target instanceof HTMLTextAreaElement
                    || target instanceof HTMLSelectElement
                    || target.isContentEditable;
                if (!lightbox.classList.contains('active') || isTyping) return;
                if (event.key === 'ArrowLeft') {
                    event.preventDefault();
                    changeLightboxPhoto(-1);
                } else if (event.key === 'ArrowRight') {
                    event.preventDefault();
                    changeLightboxPhoto(1);
                }
            });
            document.getElementById('lightboxCommentForm').addEventListener('submit', submitPhotoComment);
            const syncMobileLightboxViewport = () => {
                const lightbox = document.getElementById('lightbox');
                const panel = document.querySelector('#lightbox .lightbox-comment-panel');
                const vv = window.visualViewport;
                if (!lightbox || !panel || !lightbox.classList.contains('active') || !vv) {
                    if (panel) panel.style.bottom = '';
                    return;
                }
                const keyboardHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
                panel.style.bottom = keyboardHeight > 40 ? `${keyboardHeight + 8}px` : '';
            };
            if (window.visualViewport) {
                window.visualViewport.addEventListener('resize', syncMobileLightboxViewport);
                window.visualViewport.addEventListener('scroll', syncMobileLightboxViewport);
            }
            document.getElementById('lightboxCommentInput')?.addEventListener('focus', () => {
                setTimeout(syncMobileLightboxViewport, 120);
            });
            document.getElementById('lightboxCommentInput')?.addEventListener('blur', () => {
                setTimeout(syncMobileLightboxViewport, 120);
            });
            document.getElementById('lightbox').addEventListener('touchstart', (event) => {
                lightboxTouchStartX = event.changedTouches[0].clientX;
            }, { passive: true });
            document.getElementById('lightbox').addEventListener('touchend', (event) => {
                if (lightboxScale > 1 || event.changedTouches.length > 1) return;
                const distance = event.changedTouches[0].clientX - lightboxTouchStartX;
                if (Math.abs(distance) < 55) return;
                changeLightboxPhoto(distance < 0 ? 1 : -1);
            }, { passive: true });
            const lightboxImage = document.getElementById('lightboxImage');
            lightboxImage.addEventListener('wheel', (event) => {
                event.preventDefault();
                zoomLightboxImage(event.deltaY < 0 ? 0.2 : -0.2);
            }, { passive: false });
            lightboxImage.addEventListener('dblclick', () => {
                lightboxScale = lightboxScale > 1 ? 1 : 2;
                if (lightboxScale === 1) {
                    lightboxTranslateX = 0;
                    lightboxTranslateY = 0;
                }
                updateLightboxZoom();
            });
            lightboxImage.addEventListener('mousedown', (event) => {
                if (lightboxScale <= 1) return;
                lightboxMousePanning = true;
                lightboxPanStartX = event.clientX - lightboxTranslateX;
                lightboxPanStartY = event.clientY - lightboxTranslateY;
                lightboxImage.style.cursor = 'grabbing';
                event.preventDefault();
            });
            window.addEventListener('mousemove', (event) => {
                if (!lightboxMousePanning) return;
                lightboxTranslateX = event.clientX - lightboxPanStartX;
                lightboxTranslateY = event.clientY - lightboxPanStartY;
                updateLightboxZoom();
            });
            window.addEventListener('mouseup', () => {
                lightboxMousePanning = false;
                lightboxImage.style.cursor = 'pointer';
            });
            lightboxImage.addEventListener('touchstart', (event) => {
                if (event.touches.length === 2) {
                    lightboxTouchStartDistance = getTouchDistance(event.touches);
                    const midpoint = getTouchMidpoint(event.touches);
                    const bounds = lightboxImage.getBoundingClientRect();
                    lightboxImage.style.transformOrigin = `${((midpoint.x - bounds.left) / bounds.width) * 100}% ${((midpoint.y - bounds.top) / bounds.height) * 100}%`;
                } else if (event.touches.length === 1 && lightboxScale > 1) {
                    lightboxPanStartX = event.touches[0].clientX - lightboxTranslateX;
                    lightboxPanStartY = event.touches[0].clientY - lightboxTranslateY;
                }
            }, { passive: true });
            lightboxImage.addEventListener('touchmove', (event) => {
                if (event.touches.length === 1 && lightboxScale > 1) {
                    lightboxTranslateX = event.touches[0].clientX - lightboxPanStartX;
                    lightboxTranslateY = event.touches[0].clientY - lightboxPanStartY;
                    updateLightboxZoom();
                    event.preventDefault();
                    return;
                }
                if (event.touches.length !== 2) return;
                const distance = getTouchDistance(event.touches);
                if (lightboxTouchStartDistance > 0) {
                    lightboxScale = Math.min(4, Math.max(1, lightboxScale * distance / lightboxTouchStartDistance));
                    lightboxTouchStartDistance = distance;
                    if (lightboxScale === 1) {
                        lightboxTranslateX = 0;
                        lightboxTranslateY = 0;
                    }
                    updateLightboxZoom();
                }
                event.preventDefault();
            }, { passive: false });
            document.getElementById('lightboxHeart').addEventListener('click', () => {
                const photo = state.displayPhotos[state.currentLightboxIndex];
                if (photo) toggleFavorite(photo.id);
            });

            document.getElementById('deleteRecentAlbumBtn').addEventListener('click', () => {
                document.querySelector('.saved-albums').classList.add('delete-mode');
            });
            document.getElementById('showDeletedAlbumsBtn').addEventListener('click', () => {
                document.getElementById('deletedAlbumsHistory').classList.toggle('visible');
                renderDeletedAlbumsHistory();
            });
            document.getElementById('cancelDeleteAlbumsBtn').addEventListener('click', () => {
                document.querySelector('.saved-albums').classList.remove('delete-mode');
            });
            document.getElementById('confirmDeleteAlbumsBtn').addEventListener('click', deleteSelectedAlbums);
            renderDeletedAlbumsHistory();
        }

        function initializeUserProfile() {
            const user = window.__APP_USER__ || {};
            updateUserProfile(user);
        }

        function updateUserProfile(user) {
            const isLoggedIn = Boolean(user && user.id);
            const isImpersonating = Boolean(user && user.isSuperAdminViewing);
            const name = isLoggedIn ? ((isImpersonating ? user.realAdminName : user.name) || 'PicflowPro') : 'Khách';
            const displayName = isImpersonating ? `${name} (Admin)` : name;
            const email = isLoggedIn ? ((isImpersonating ? user.realAdminEmail : user.email) || '') : '';
            const avatarUrl = (isImpersonating ? user.realAdminLogo : (user && (user.logo || user.avatar))) || '';
            const loginBtn = document.getElementById('loginBtnHeader');
            const userPanel = document.getElementById('userPanel');
            const notifBtn = document.getElementById('notificationBtn');
            if (loginBtn) loginBtn.style.display = 'none';
            if (userPanel) userPanel.style.display = isLoggedIn ? 'inline-flex' : 'none';
            if (notifBtn) notifBtn.style.display = isLoggedIn ? 'inline-flex' : 'none';
            document.getElementById('userNameText').textContent = displayName;
            document.getElementById('userEmailText').textContent = email;
            renderAvatarElement(document.getElementById('userAvatar'), avatarUrl, name);
            document.getElementById('greetingName').textContent = displayName;
            document.getElementById('greetingEmail').textContent = email;
            renderAvatarElement(document.getElementById('accountAvatar'), avatarUrl, name);
            const accList = document.querySelector('#accountMenu .account-menu-list');
            if (accList) {
                const existingRet = document.getElementById('accountReturnAdminBtn');
                if (isImpersonating && !existingRet) {
                    const retBtn = document.createElement('button');
                    retBtn.id = 'accountReturnAdminBtn';
                    retBtn.type = 'button';
                    retBtn.className = 'account-menu-item';
                    retBtn.style.cssText = 'color:#9a6b2f;background:rgba(185,165,138,.16);margin-bottom:.25rem;font-weight:700;';
                    retBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>Quay lại trang Admin`;
                    retBtn.addEventListener('click', () => {
                        window.PhotoSelectAPI?.clearStudioImpersonation?.();
                        sessionStorage.removeItem('photoSelectAdminViewStudioId');
                        sessionStorage.removeItem('workspaceStudioSlug');
                        sessionStorage.removeItem('workspaceStudioName');
                        window.location.href = window.location.protocol === 'file:' ? 'admin.html' : '/admin';
                    });
                    accList.prepend(retBtn);
                } else if (!isImpersonating && existingRet) {
                    existingRet.remove();
                }
            }
            if (isLoggedIn) {
                window.PhotoSelectAPI?.syncStudioWorkspaceUI?.(user);
                syncProfileModalFromUser();
                loadUserNotifications();
                updatePhoneAlert();
            }
        }

        function updateAlbumVisibility() {
            const isLoggedIn = Boolean((window.__APP_USER__ || {}).id);
            const savedAlbums = document.querySelector('.saved-albums');
            const manageAlbumsButton = document.getElementById('manageAlbumsBtn');
            if (savedAlbums) savedAlbums.style.display = isLoggedIn ? '' : 'none';
            if (manageAlbumsButton) manageAlbumsButton.style.display = isLoggedIn ? 'inline-flex' : 'none';
        }

        async function toggleCommentSummary() {
            const panel = document.getElementById('commentSummaryPanel');
            const button = document.getElementById('commentStatBtn');
            const content = document.getElementById('commentSummaryContent');
            const isOpen = panel.classList.toggle('open');
            button.setAttribute('aria-expanded', String(isOpen));
            if (!isOpen) return;

            if (allPhotoComments) {
                renderCommentSummary(allPhotoComments);
                return;
            }

            content.className = 'comment-summary-loading';
            content.textContent = 'Đang tải bình luận...';
            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'load_all_comments' })
                });
                const result = await response.json();
                if (!response.ok || !result.success) throw new Error('comment loading failed');
                allPhotoComments = result.data || [];
                renderCommentSummary(allPhotoComments);
            } catch (error) {
                content.className = 'comment-summary-empty';
                content.textContent = 'Không thể tải danh sách bình luận.';
            }
        }

        function renderCommentSummary(comments) {
            const content = document.getElementById('commentSummaryContent');
            content.replaceChildren();

            // Lọc danh sách ảnh theo đúng thư mục con đang được chọn (hoặc tất cả nếu chọn 'all')
            const targetPhotos = state.currentCategory === 'all'
                ? state.photos
                : state.photos.filter(p => p.category === state.currentCategory);

            const photoIdsInFilter = new Set(targetPhotos.map(p => String(p.id)));
            const albumFilteredComments = (comments || []).filter(c => photoIdsInFilter.has(String(c.photo_id)));

            if (!albumFilteredComments.length) {
                content.className = 'comment-summary-empty';
                content.textContent = 'Chưa có bình luận nào trong thư mục này.';
                return;
            }
            content.className = '';
            const groupedComments = new Map();
            albumFilteredComments.forEach(comment => {
                const photoId = String(comment.photo_id);
                if (!groupedComments.has(photoId)) groupedComments.set(photoId, []);
                groupedComments.get(photoId).push(comment);
            });
            groupedComments.forEach((photoComments, photoId) => {
                const item = document.createElement('div');
                item.className = 'comment-summary-item';
                const photo = state.photos.find(photoItem => String(photoItem.id) === photoId);
                const photoName = document.createElement('strong');
                photoName.textContent = `${photo?.name || `Ảnh ${photoId}`} (${photoComments.length} bình luận)`;
                const text = document.createElement('small');
                text.textContent = photoComments.map(comment => `${comment.author || 'Khách'}: ${comment.comment_text}`).join('\n');
                item.append(photoName, text);
                content.appendChild(item);
            });
        }

        function toggleAccountMenu(event) {
            event.stopPropagation();
            if (!(window.__APP_USER__ || {}).id) {
                openAuthModal('login');
                return;
            }
            const panel = document.getElementById('userPanel');
            const isOpen = panel.classList.toggle('open');
            panel.setAttribute('aria-expanded', String(isOpen));
        }

        document.addEventListener('click', (event) => {
            const panel = document.getElementById('userPanel');
            if (!panel) return;
            if (!panel.contains(event.target)) {
                panel.classList.remove('open');
                panel.setAttribute('aria-expanded', 'false');
            }
        });

        function renderAvatarElement(element, avatarUrl, initials) {
            if (!element) return;
            const safeInitials = (initials || 'U').charAt(0).toUpperCase();
            if (avatarUrl) {
                element.textContent = '';
                element.style.backgroundImage = `url('${avatarUrl}')`;
                element.style.backgroundColor = '#f3f4f6';
                element.setAttribute('data-has-image', 'true');
                return;
            }
            element.style.backgroundImage = 'none';
            element.style.backgroundColor = '#1E1E24';
            element.style.background = 'linear-gradient(135deg, #1E1E24 0%, #3A3229 100%)';
            element.style.color = '#F3DFC1';
            element.textContent = safeInitials;
            element.removeAttribute('data-has-image');
        }

        function syncProfileModalFromUser() {
            const user = window.__APP_USER__ || {};
            const name = user.name || 'PicflowPro';
            const email = user.email || 'Chưa đăng nhập';
            const logo = String(user.logo || user.avatar || '').trim();
            const nameInput = document.getElementById('profileNameInput');
            const emailInput = document.getElementById('profileEmailInput');
            const phoneInput = document.getElementById('profilePhoneInput');
            const logoInput = document.getElementById('profileLogoValue');
            const logoPreview = document.getElementById('profileLogoPreview');
            if (nameInput) nameInput.value = name;
            if (emailInput) emailInput.value = email;
            if (phoneInput) phoneInput.value = user.phone || '';
            if (logoInput) logoInput.value = logo;
            if (logoPreview) {
                logoPreview.src = logo || 'photowedding/logo/picflowpro-monogram.svg';
                logoPreview.style.objectFit = logo ? 'cover' : 'contain';
            }
        }

        function openProfileModal() {
            syncProfileModalFromUser();
            const msg = document.getElementById('profileMessage');
            if (msg) msg.textContent = '';
            document.getElementById('userPanel').classList.remove('open');
            document.getElementById('profileModal').classList.add('active');
        }

        function updatePhoneAlert() {
            const button = document.getElementById('notificationBtn');
            if (!button) return;
            const missingPhone = Boolean((window.__APP_USER__ || {}).id) && !String((window.__APP_USER__ || {}).phone || '').trim();
            button.classList.toggle('has-alert', missingPhone);
            button.title = missingPhone ? 'Vui lòng cập nhật số điện thoại' : 'Thông báo';
            button.setAttribute('aria-label', button.title);
        }

        async function saveProfilePhone() {
            const message = document.getElementById('profileMessage');
            const name = (document.getElementById('profileNameInput')?.value || '').trim();
            const phone = (document.getElementById('profilePhoneInput')?.value || '').trim();
            const logo = (document.getElementById('profileLogoValue')?.value || '').trim();
            if (!name) {
                if (message) message.textContent = 'Vui lòng nhập Tên Studio.';
                return;
            }
            message.textContent = 'Đang lưu...';
            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'update_studio_profile', name, phone, logo })
                });
                const result = await response.json();
                message.textContent = result.message || (result.success ? 'Đã cập nhật thông tin Studio.' : 'Không thể cập nhật.');
                if (result.success) {
                    window.__APP_USER__ = result.user;
                    updateUserProfile(result.user);
                    showToast('Đã lưu tên & logo Studio');
                }
            } catch (error) { message.textContent = 'Không thể kết nối máy chủ.'; }
        }

        let userNotifications = [];
        async function loadUserNotifications() {
            if (!(window.__APP_USER__ || {}).id) return;
            try {
                const response = await fetch('photowedding/app.php', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ action:'get_notifications' }) });
                const result = await response.json();
                if (!result.success) return;
                userNotifications = result.notifications || [];
                const unread = userNotifications.filter(item => Number(item.is_read) === 0).length;
                const badge = document.getElementById('notificationBadge');
                badge.hidden = unread === 0;
                badge.textContent = unread > 9 ? '9+' : String(unread);
                document.getElementById('notificationBtn').classList.toggle('has-alert', unread > 0 || !String((window.__APP_USER__ || {}).phone || '').trim());
            } catch (error) { /* Thông báo không làm gián đoạn ứng dụng chính. */ }
        }

        function openNotificationModal() {
            if (!(window.__APP_USER__ || {}).id) { openAuthModal('login'); return; }
            const list = document.getElementById('notificationList');
            const notificationButton = document.getElementById('notificationBtn');
            const notificationContent = document.querySelector('#notificationModal .modal-content');
            if (notificationButton && notificationContent) {
                const buttonRect = notificationButton.getBoundingClientRect();
                const contentWidth = Math.min(390, window.innerWidth - 32);
                const left = Math.max(8, Math.min(buttonRect.right - contentWidth, window.innerWidth - contentWidth - 8));
                notificationContent.style.top = `${buttonRect.bottom + 8}px`;
                notificationContent.style.left = `${left}px`;
                notificationContent.style.right = 'auto';
            }
            list.replaceChildren();
            if (!String((window.__APP_USER__ || {}).phone || '').trim()) {
                const phoneNotice = document.createElement('article');
                phoneNotice.className = 'notification-item unread';
                phoneNotice.innerHTML = '<strong>Cần cập nhật số điện thoại</strong><small>Bảo mật tài khoản</small><p>Vui lòng cập nhật số điện thoại để Quản trị viên hỗ trợ xác thực tài khoản khi cần thiết.</p><button type="button" class="btn btn-primary">Cập nhật ngay</button>';
                phoneNotice.querySelector('button').addEventListener('click', () => { closeNotificationModal(); openProfileModal(); });
                list.appendChild(phoneNotice);
            }
            if (!userNotifications.length && !list.children.length) { list.innerHTML = '<p class="hint">Chưa có thông báo mới.</p>'; }
            userNotifications.forEach(item => {
                const article = document.createElement('article');
                article.className = `notification-item ${Number(item.is_read) === 0 ? 'unread' : ''}`;
                article.innerHTML = `<strong></strong><small></small><p></p>`;
                article.querySelector('strong').textContent = item.title;
                article.querySelector('small').textContent = item.created_at || '';
                article.querySelector('p').textContent = item.message;
                list.appendChild(article);
                if (Number(item.is_read) === 0) fetch('photowedding/app.php', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ action:'mark_notification_read', notification_id:item.id }) });
            });
            document.getElementById('notificationBadge').hidden = true;
            updatePhoneAlert();
            document.getElementById('notificationModal').classList.add('active');
        }

        function closeNotificationModal() { document.getElementById('notificationModal').classList.remove('active'); }

        function closeProfileModal() {
            document.getElementById('profileModal').classList.remove('active');
        }

        function openPasswordModal(event) {
            event.stopPropagation();
            document.getElementById('userPanel').classList.remove('open');
            document.getElementById('passwordMessage').textContent = '';
            document.getElementById('passwordForm').reset();
            document.getElementById('passwordModal').classList.add('active');
            requestAnimationFrame(() => document.querySelector('#passwordForm input[name="old_password"]')?.focus());
        }

        function closePasswordModal() {
            document.getElementById('passwordModal').classList.remove('active');
        }

        function getInterfaceSettings() {
            try {
                const saved = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || '{}');
                const dashboardTheme = localStorage.getItem('photoSelectDashboardTheme');
                const savedTheme = saved.theme === 'dark' || saved.theme === 'sage'
                    ? saved.theme
                    : (dashboardTheme === 'dark' || (dashboardTheme !== 'light' && localStorage.getItem(THEME_STORAGE_KEY) === 'dark') ? 'dark' : 'sage');
                return {
                    showWelcome: saved.showWelcome !== false,
                    showGuide: saved.showGuide !== false,
                    showJump: saved.showJump !== false,
                    showSavedAlbums: saved.showSavedAlbums !== false,
                    compactMode: Boolean(saved.compactMode),
                    highContrast: Boolean(saved.highContrast),
                    strongBorder: Boolean(saved.strongBorder),
                    accentColor: saved.accentColor || 'gold',
                    fontScale: saved.fontScale || 'normal',
                    theme: savedTheme
                };
            } catch (error) {
                return {
                    showWelcome: true,
                    showGuide: true,
                    showJump: true,
                    showSavedAlbums: true,
                    compactMode: false,
                    highContrast: false,
                    strongBorder: false,
                    accentColor: 'gold',
                    fontScale: 'normal',
                    theme: 'sage'
                };
            }
        }

        function applyAccentSettings(accentColor) {
            const palette = {
                gold: {
                    accent: '#d4af37',
                    accentHover: '#f0cb5f',
                    accentGradient: 'linear-gradient(135deg, #d4af37 0%, #f0cb5f 100%)'
                },
                blue: {
                    accent: '#3b82f6',
                    accentHover: '#60a5fa',
                    accentGradient: 'linear-gradient(135deg, #2563eb 0%, #60a5fa 100%)'
                },
                green: {
                    accent: '#22c55e',
                    accentHover: '#4ade80',
                    accentGradient: 'linear-gradient(135deg, #16a34a 0%, #4ade80 100%)'
                }
            };

            const selected = palette[accentColor] || palette.gold;
            document.body.style.setProperty('--accent', selected.accent);
            document.body.style.setProperty('--accent-hover', selected.accentHover);
            document.body.style.setProperty('--accent-gradient', selected.accentGradient);
            const button = document.getElementById('themeToggleBtn');
            if (button && !document.body.getAttribute('data-theme')) {
                button.style.setProperty('background', selected.accentGradient);
            }
        }

        function applyInterfaceSettings(settings = getInterfaceSettings()) {
            document.body.classList.toggle('hide-welcome-section', !settings.showWelcome);
            document.body.classList.toggle('hide-usage-guide', !settings.showGuide);
            document.body.classList.toggle('hide-page-jump', !settings.showJump);
            document.body.classList.toggle('hide-saved-albums', !settings.showSavedAlbums);
            document.body.classList.toggle('compact-interface', settings.compactMode);
            document.body.classList.toggle('high-contrast-interface', settings.highContrast);
            document.body.classList.toggle('strong-border-interface', settings.strongBorder);

            const fontMap = {
                normal: '1rem',
                large: '1.06rem',
                xlarge: '1.14rem'
            };
            document.body.style.fontSize = fontMap[settings.fontScale] || '1rem';

            const theme = settings.theme === 'dark' ? 'dark' : 'sage';
            applyTheme(theme);
            applyAccentSettings(settings.accentColor || 'gold');

            const welcome = document.querySelector('.main-welcome');
            const usageGuide = document.querySelector('.usage-guide');
            const jumpControls = document.querySelector('.page-jump-controls');
            const savedAlbums = document.querySelector('.saved-albums');

            if (welcome) welcome.style.display = settings.showWelcome ? '' : 'none';
            if (usageGuide) usageGuide.style.display = settings.showGuide ? '' : 'none';
            if (jumpControls) jumpControls.style.display = settings.showJump ? '' : 'none';
            if (savedAlbums) savedAlbums.style.display = settings.showSavedAlbums ? '' : 'none';

            if (settings.compactMode) {
                document.body.style.setProperty('--panel-padding', '0.8rem');
            } else {
                document.body.style.removeProperty('--panel-padding');
            }

            if (settings.highContrast) {
                document.body.style.setProperty('--border', 'rgba(255, 255, 255, 0.7)');
                document.body.style.setProperty('--text', '#f8fafc');
                document.body.style.setProperty('--primary', '#f8fafc');
                document.body.style.setProperty('--secondary', '#e2e8f0');
                document.body.style.setProperty('--card-bg', 'rgba(15, 23, 42, 0.98)');
            } else {
                document.body.style.removeProperty('--border');
                document.body.style.removeProperty('--text');
                document.body.style.removeProperty('--primary');
                document.body.style.removeProperty('--secondary');
                document.body.style.removeProperty('--card-bg');
            }

            if (settings.strongBorder) {
                document.body.style.setProperty('--border', 'rgba(255, 255, 255, 0.75)');
            } else {
                document.body.style.removeProperty('--border');
            }
        }

        function openSettingsModal() {
            syncSettingsThemeButtons();
            document.getElementById('settingsThemeStatus').textContent = '';
            const userPanel = document.getElementById('userPanel');
            userPanel.classList.remove('open');
            userPanel.setAttribute('aria-expanded', 'false');
            document.getElementById('settingsModal').classList.add('active');
        }

        function closeSettingsModal() {
            document.getElementById('settingsModal').classList.remove('active');
        }

        function syncSettingsThemeButtons() {
            const activeTheme = document.body.dataset.theme === 'dark' ? 'dark' : 'sage';
            document.querySelectorAll('[data-settings-theme]').forEach(button => {
                button.setAttribute('aria-pressed', String(button.dataset.settingsTheme === activeTheme));
            });
        }

        async function selectInterfaceTheme(theme) {
            if (theme !== 'sage' && theme !== 'dark') return;
            const settings = getInterfaceSettings();
            settings.theme = theme;
            try {
                await window.PhotoSelectAPI?.saveInterfaceSettings(settings);
            localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
                applyInterfaceSettings(settings);
                document.getElementById('settingsThemeStatus').textContent = `Đã áp dụng giao diện ${theme === 'dark' ? 'tối' : 'sáng'} cho các trang.`;
            } catch (error) {
                document.getElementById('settingsThemeStatus').textContent = 'Không thể lưu lựa chọn giao diện trên trình duyệt này.';
                console.error('Không thể lưu giao diện.', error);
            }
        }

        async function submitPasswordForm(event) {
            event.preventDefault();
            const message = document.getElementById('passwordMessage');
            const payload = Object.fromEntries(new FormData(event.currentTarget));
            payload.action = 'change_password';
            message.textContent = 'Đang cập nhật...';
            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: new URLSearchParams(payload)
                });
                const result = await response.text();
                if (!response.ok || result !== 'success') throw new Error(result);
                closePasswordModal();
                showToast('✅ Đổi mật khẩu thành công');
            } catch (error) {
                message.textContent = error.message || 'Không thể đổi mật khẩu.';
            }
        }

        function logoutUser(event) {
            event.stopPropagation();
            if (window.PhotoSelectAPI?.isMockMode?.()) {
                localStorage.setItem('photoSelectStaticUserId', '0');
                window.location.href = window.location.protocol === 'file:' ? 'login.html' : 'login';
                return;
            }
            window.location.href = './?logout=1';
        }

        function getFocusableElements(container = document) {
            return Array.from(container.querySelectorAll('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])'))
                .filter(element => {
                    if (element.closest('[hidden]')) return false;
                    if (element.offsetParent === null && element !== document.activeElement) return false;
                    return true;
                });
        }

        function handleModalTabNavigation(event, modalElement) {
            if (!modalElement || !modalElement.classList.contains('active')) return;
            if (event.key !== 'Tab') return;
            const focusables = getFocusableElements(modalElement);
            if (!focusables.length) return;
            const currentIndex = focusables.indexOf(document.activeElement);
            const nextIndex = event.shiftKey
                ? (currentIndex <= 0 ? focusables.length - 1 : currentIndex - 1)
                : (currentIndex === -1 || currentIndex === focusables.length - 1 ? 0 : currentIndex + 1);
            event.preventDefault();
            focusables[nextIndex].focus();
        }

        function focusFirstAuthField() {
            const activeForm = document.querySelector('.auth-form.active');
            if (!activeForm) return;
            const firstField = activeForm.querySelector('input, select, textarea, button');
            if (firstField) {
                requestAnimationFrame(() => firstField.focus());
            }
        }

        function openAuthModal(tab = 'login') {
            closeSettingsModal();
            switchAuthTab(tab);
            document.getElementById('authModal').classList.add('active');
            syncAuthModalSignupAvailability();
            focusFirstAuthField();
        }

        function closeAuthModal() {
            document.getElementById('authModal').classList.remove('active');
            document.getElementById('authMessage').textContent = '';
        }

        function switchAuthTab(target) {
            const regTab = document.querySelector('[data-auth-tab="register"]');
            const resolved = (target === 'register' && regTab && regTab.hidden) ? 'login' : target;
            document.querySelectorAll('[data-auth-tab]').forEach(tab => tab.classList.toggle('active', tab.dataset.authTab === resolved));
            document.querySelectorAll('[data-auth-form]').forEach(form => form.classList.toggle('active', form.dataset.authForm === resolved));
            document.getElementById('authMessage').textContent = '';
            focusFirstAuthField();
        }

        async function syncAuthModalSignupAvailability() {
            const regTab = document.querySelector('[data-auth-tab="register"]');
            const regForm = document.querySelector('[data-auth-form="register"]');
            if (!regTab || !regForm) return;
            try {
                const res = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'signup_status' })
                });
                const data = await res.json();
                const enabled = data?.enabled !== false;
                regTab.hidden = !enabled;
                regForm.hidden = !enabled;
                if (!enabled) switchAuthTab('login');
            } catch {
                regTab.hidden = true;
                regForm.hidden = true;
            }
        }

        function validateGmailEmail(email, { showMessage = true, messageElement = null } = {}) {
            const normalized = String(email || '').trim().toLowerCase();
            if (!normalized) {
                if (showMessage && messageElement) messageElement.textContent = 'Vui lòng nhập email.';
                return { valid: false, message: 'Vui lòng nhập email.' };
            }
            if (!normalized.includes('@')) {
                if (showMessage && messageElement) messageElement.textContent = 'Thiếu @ trong email. Vui lòng thêm @ và nhập đúng định dạng.';
                return { valid: false, message: 'Thiếu @ trong email. Vui lòng thêm @ và nhập đúng định dạng.' };
            }
            if (!/^[^\s@]+@gmail\.com$/i.test(normalized)) {
                if (showMessage && messageElement) messageElement.textContent = 'Chỉ chấp nhận email @gmail.com. Vui lòng dùng địa chỉ Gmail.';
                return { valid: false, message: 'Chỉ chấp nhận email @gmail.com. Vui lòng dùng địa chỉ Gmail.' };
            }
            return { valid: true, message: '' };
        }

        async function submitAuthForm(event) {
            event.preventDefault();
            const form = event.currentTarget;
            const message = document.getElementById('authMessage');
            const payload = Object.fromEntries(new FormData(form));
            payload.action = form.dataset.authForm;

            if (payload.action === 'register') {
                const email = String(payload.email || '').trim();
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    message.textContent = 'Vui lòng nhập địa chỉ email hợp lệ.';
                    return;
                }
                if (String(payload.password || '') !== String(payload.confirm_password || '')) {
                    message.textContent = 'Mật khẩu xác nhận không khớp.';
                    return;
                }
            } else if (payload.action === 'forgot') {
                const email = String(payload.email || '').trim();
                const validation = validateGmailEmail(email, { showMessage: true, messageElement: message });
                if (!validation.valid) {
                    return;
                }
            }

            if (payload.action === 'login') {
                const loginIdentifier = String(payload.login_id || payload.email || '').trim();
                if (!/^\d+$/.test(loginIdentifier) && !loginIdentifier.includes('@')) {
                    const validation = validateGmailEmail(loginIdentifier, { showMessage: true, messageElement: message });
                    if (!validation.valid) {
                        return;
                    }
                }
                if (!/^\d+$/.test(loginIdentifier) && loginIdentifier.includes('@')) {
                    const validation = validateGmailEmail(loginIdentifier, { showMessage: true, messageElement: message });
                    if (!validation.valid) {
                        return;
                    }
                }
            }

            message.textContent = 'Đang xử lý...';

            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                const result = await response.json();
                message.textContent = result.message || result.error || (result.success ? 'Thành công.' : 'Không thể xử lý yêu cầu.');
                if (result.success && (payload.action === 'login' || payload.action === 'register')) {
                    const user = result.user || result.studio;
                    if (!user || !user.id) {
                        message.textContent = 'Đăng nhập thành công nhưng chưa nhận được thông tin tài khoản. Vui lòng tải lại trang.';
                        console.error('Auth response did not include a valid user.', result);
                        return;
                    }
                    window.__APP_USER__ = user;
                    updateUserProfile(user);
                    document.body.classList.toggle('guest-shared-view', isGuestSharedView());
                    updateAlbumVisibility();
                    loadUserAlbums();
                    document.getElementById('loginBtnHeader').style.display = 'none';
                    closeAuthModal();
                    if (!CONFIG.IS_SHARED_ALBUM) {
                        window.location.replace('./');
                        return;
                    }
                    showToast(payload.action === 'register' ? '✅ Đăng ký Dùng thử 14 ngày thành công' : '✅ Đăng nhập thành công');
                }
            } catch (error) {
                message.textContent = 'Không thể kết nối máy chủ. Vui lòng thử lại.';
            }
        }


        async function toggleTheme() {
            const nextTheme = document.body.getAttribute('data-theme') === 'sage' ? 'dark' : 'sage';
            const settings = getInterfaceSettings();
            settings.theme = nextTheme;
            await window.PhotoSelectAPI?.saveInterfaceSettings(settings);
            localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
            applyTheme(nextTheme);
        }

        function applyTheme(theme) {
            const isSage = theme === 'sage';
            document.documentElement.dataset.dashboardTheme = isSage ? 'light' : 'dark';
            document.body.setAttribute('data-theme', isSage ? 'sage' : 'dark');
            localStorage.setItem(THEME_STORAGE_KEY, isSage ? 'sage' : 'dark');
            localStorage.setItem('photoSelectDashboardTheme', isSage ? 'light' : 'dark');
            syncSettingsThemeButtons();
        }

        function toggleAdminChat() {
            const chat = document.getElementById('adminChat');
            const isOpen = chat.classList.toggle('open');
            document.getElementById('adminChatToggle').setAttribute('aria-expanded', String(isOpen));
            if (isOpen) {
                loadAdminChat();
                document.getElementById('adminChatInput').focus();
            }
        }

        function toggleAdminChatReportMode() {
            const form = document.getElementById('adminChatForm');
            const input = document.getElementById('adminChatInput');
            const button = document.getElementById('adminChatReportToggle');
            const enabled = form.dataset.reportMode !== 'true';
            form.dataset.reportMode = String(enabled);
            input.maxLength = enabled ? 300 : 2000;
            input.placeholder = enabled ? 'Mô tả lỗi bạn gặp phải...' : 'Ví dụ: Tôi muốn góp ý về cách hiển thị ảnh...';
            button.classList.toggle('is-active', enabled);
            button.setAttribute('aria-pressed', String(enabled));
            document.getElementById('adminChatSubmit').textContent = enabled ? 'Gửi báo lỗi' : 'Gửi góp ý';
            input.focus();
        }

        function renderAdminChatMessages(messages) {
            const container = document.getElementById('adminChatMessages');
            container.replaceChildren();
            if (!messages.length) {
                const empty = document.createElement('div');
                empty.className = 'admin-chat-empty';
                empty.textContent = 'Chưa có tin nhắn nào.';
                container.appendChild(empty);
                return;
            }
            messages.forEach(item => {
                const bubble = document.createElement('div');
                bubble.className = `admin-chat-bubble ${item.sender_type === 'guest' ? 'guest' : 'admin'}`;
                const sender = document.createElement('small');
                sender.textContent = item.sender_type === 'guest' ? 'Bạn' : 'Admin';
                const text = document.createElement('span');
                text.textContent = item.message;
                bubble.append(sender, text);
                container.appendChild(bubble);
            });
            container.scrollTop = container.scrollHeight;
        }

        async function loadAdminChat() {
            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'load_chat', conversation_id: adminChatConversationId })
                });
                const result = await response.json();
                if (!response.ok || !result.success) return;
                if (result.conversation_id && result.conversation_id !== adminChatConversationId) {
                    adminChatConversationId = result.conversation_id;
                }
                const messages = result.data || [];
                const latestAdminMessage = [...messages].reverse().find(item => item.sender_type === 'admin');
                const latestAdminMessageId = Number(latestAdminMessage?.id || 0);
                if (hasLoadedAdminChat && latestAdminMessageId > lastAdminChatMessageId && !document.getElementById('adminChat').classList.contains('open')) {
                    showToast('💬 Admin vừa phản hồi');
                }
                if (latestAdminMessageId > lastAdminChatMessageId) {
                    lastAdminChatMessageId = latestAdminMessageId;
                }
                hasLoadedAdminChat = true;
                renderAdminChatMessages(messages);
                document.getElementById('adminChatTyping').textContent = result.typing?.type === 'admin'
                    ? `${result.typing.name || 'Admin'} đang nhập`
                    : '';
            } catch (error) {
                console.warn('Không thể tải lịch sử chat.', error);
            }
        }

        function sendAdminChatTyping() {
            // No-op on serverless Functions to avoid unnecessary per-keystroke API invocations.
        }

        function handleAdminChatTyping() {}

        async function submitAdminFeedback(event) {
            event.preventDefault();
            const input = document.getElementById('adminChatInput');
            const submit = document.getElementById('adminChatSubmit');
            const message = document.getElementById('adminChatMessage');
            const text = input.value.trim();
            if (!text) return;
            const isBugReport = document.getElementById('adminChatForm').dataset.reportMode === 'true';
            const messageText = isBugReport
                ? `[BÁO LỖI]\nTrang: ${window.location.pathname}\nThời gian: ${new Date().toLocaleString('vi-VN')}\nMô tả: ${text}`
                : text;

            window.clearTimeout(adminChatTypingTimer);
            sendAdminChatTyping(false);
            submit.disabled = true;
            message.textContent = 'Đang gửi...';
            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'contact_admin', message: messageText })
                });
                const result = await response.json();
                if (!response.ok || !result.success) throw new Error(result.message || 'Không thể gửi góp ý.');
                adminChatConversationId = result.conversation_id || adminChatConversationId;
                renderAdminChatMessages(result.data || []);
                input.value = '';
                if (isBugReport) toggleAdminChatReportMode();
                message.textContent = result.message;
            } catch (error) {
                message.textContent = error.message || 'Không thể kết nối máy chủ.';
            } finally {
                submit.disabled = false;
            }
        }

        function extractFolderIdFromUrl(url) {
            const match = url.match(/folders\/([a-zA-Z0-9_-]+)/) || url.match(/id=([a-zA-Z0-9_-]+)/);
            return match ? match[1] : url.trim();
        }

        function extractFolderId() {
            if (!(window.__APP_USER__ || {}).id) {
                openAuthModal('login');
                return;
            }

            const link = document.getElementById('folderLink').value.trim();
            const id = extractFolderIdFromUrl(link);
            if (id) {
                document.getElementById('folderId').value = id;
                showToast('✅ Trích xuất ID thành công: ' + id);
            } else {
                showToast('❌ Link không đúng định dạng');
            }
        }

        function showProtectedShareForm() {
            document.getElementById('shareSecurityQuestion').hidden = true;
            document.getElementById('shareCodeForm').hidden = false;
            document.getElementById('shareAccessCode').focus();
        }

        function resetShareModal() {
            document.getElementById('shareSecurityQuestion').hidden = false;
            document.getElementById('shareCodeForm').hidden = true;
            document.getElementById('shareAccessCode').value = '';
            document.getElementById('shareUrlInput').value = '';
            document.getElementById('shareSecurityMessage').textContent = '';
            document.getElementById('shareQrImage').src = '';
            document.getElementById('shareQrImage').hidden = true;
            document.getElementById('shareQrPlaceholder').hidden = false;
        }

        async function shareAlbum() {
            const folderId = document.getElementById('folderId').value.trim() || CONFIG.DRIVE_FOLDER_ID;
            if (!folderId) {
                showToast('❌ Hãy nhập hoặc tải album trước khi chia sẻ');
                return;
            }
            resetShareModal();
            document.getElementById('shareModal').classList.add('active');
        }

        async function createShareLink(accessCode) {
            const folderId = document.getElementById('folderId').value.trim() || CONFIG.DRIVE_FOLDER_ID;
            if (accessCode !== '' && (accessCode.length < 4 || accessCode.length > 64)) {
                document.getElementById('shareSecurityMessage').textContent = 'Mã bảo mật phải dài từ 4 đến 64 ký tự.';
                return;
            }

            const message = document.getElementById('shareSecurityMessage');
            message.textContent = 'Đang tạo link...';
            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'create_share_link', folder_id: folderId, access_code: accessCode })
                });
                const result = await response.json();
                if (!response.ok || !result.success) throw new Error(result.message || 'Không thể tạo link.');
                const shareUrl = new URL(result.url, window.location.href);
                const url = shareUrl.toString();
                document.getElementById('shareUrlInput').value = url;
                document.getElementById('shareQrImage').src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}`;
                document.getElementById('shareQrImage').hidden = false;
                document.getElementById('shareQrPlaceholder').hidden = true;
                message.textContent = result.requires_code ? 'Link đã được bảo vệ bằng mã bảo mật.' : 'Link không yêu cầu mã bảo mật.';
            } catch (error) {
                message.textContent = error.message || 'Không thể tạo link chia sẻ.';
                return;
            }
        }

        function closeShareModal() {
            document.getElementById('shareModal').classList.remove('active');
            resetShareModal();
        }

        async function copyShareUrl() {
            const input = document.getElementById('shareUrlInput');
            if (!input.value.trim()) {
                showShareDialogToast('⚠️ Vui lòng chọn đặt mã bảo vệ hoặc không đặt mã trước khi copy link.');
                return;
            }
            try {
                await navigator.clipboard.writeText(input.value);
                showShareDialogToast('✅ Đã sao chép link album');
            } catch (error) {
                input.select();
                document.execCommand('copy');
                showShareDialogToast('✅ Đã sao chép link album');
            }
        }

        function showShareDialogToast(message) {
            document.querySelector('.share-dialog-toast')?.remove();
            const toast = document.createElement('div');
            toast.className = 'share-dialog-toast';
            toast.textContent = message;
            document.querySelector('.share-modal-content').appendChild(toast);
            setTimeout(() => toast.remove(), 2800);
        }

        async function saveConfig() {
    if (!(window.__APP_USER__ || {}).id) {
        openAuthModal('login');
        return;
    }

    try {
        extractFolderId();
        const folderId = document.getElementById('folderId').value.trim();
        if (!folderId) return;
        
        CONFIG.DRIVE_FOLDER_ID = folderId;
        localStorage.setItem('driveFolderId', folderId);
        
        // XÓA CACHE CŨ CỦA FOLDER NÀY
        sessionStorage.removeItem(PHOTO_CACHE_PREFIX + folderId);
        
        const albumName = await getDriveFolderName(folderId, true); // true để lấy tên mới nhất từ Drive
        await saveAlbumToDatabase(folderId, albumName);
        setActiveAlbumName(albumName);
        document.getElementById('folderLink').value = '';
        
        // NẠP LẠI MỚI HOÀN TOÀN
        await loadPhotos();
    } catch (error) {
        showDriveConfigError('Không thể kết nối Google Drive. Kiểm tra GOOGLE_API_KEY, quyền thư mục và ID folder.', error);
    }
}

        function readCachedAlbumMeta(albumId) {
            const result = { name: '', cover: '' };
            try {
                const albumNames = JSON.parse(localStorage.getItem(ALBUM_NAMES_KEY) || '{}');
                const cachedName = albumNames[albumId];
                if (typeof cachedName === 'string' && cachedName.trim()) {
                    result.name = normalizeAlbumName(cachedName);
                }
            } catch (error) {
                // Ignore invalid cached names.
            }

            try {
                const cachedValue = JSON.parse(localStorage.getItem(DRIVE_COVER_CACHE_PREFIX + albumId) || 'null');
                if (cachedValue && cachedValue.savedAt > Date.now() - DRIVE_COVER_CACHE_TTL && cachedValue.url) {
                    result.cover = cachedValue.url;
                }
            } catch (error) {
                // Ignore invalid cached covers.
            }

            return result;
        }

        function attachAlbumCoverObserver() {
            if (albumCoverObserver) {
                albumCoverObserver.disconnect();
            }

            albumCoverObserver = new IntersectionObserver((entries) => {
                const visibleIds = entries
                    .filter(entry => entry.isIntersecting)
                    .map(entry => entry.target.dataset.albumId)
                    .filter(Boolean);

                visibleIds.forEach(albumId => {
                    if (albumCoverHydrating.has(String(albumId))) return;
                    albumCoverHydrating.add(String(albumId));
                    queueMicrotask(() => loadAlbumCoverIfNeeded(albumId));
                });
            }, {
                root: null,
                rootMargin: '200px',
                threshold: 0.01
            });

            document.querySelectorAll('.saved-album-thumb[data-album-id]').forEach(element => {
                albumCoverObserver.observe(element);
            });
        }

        async function loadAlbumCoverIfNeeded(albumId) {
            if (!albumId) return;
            const album = state.savedAlbums.find(item => String(item.id) === String(albumId));
            if (!album) {
                albumCoverHydrating.delete(String(albumId));
                return;
            }

            try {
                if (album.cover) {
                    albumCoverHydrating.delete(String(albumId));
                    return;
                }

                const cover = await getRandomDriveCover(String(album.id));
                if (cover) {
                    album.cover = cover;
                    renderSavedAlbums();
                }
            } catch (error) {
                // Keep the list snappy: no blocking fallback.
            } finally {
                albumCoverHydrating.delete(String(albumId));
            }
        }

        async function loadUserAlbums() {
            try {
                const [albumsResponse, deletedResponse] = await Promise.all([
                    fetch('photowedding/app.php', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'load_albums' })
                    }),
                    fetch('photowedding/app.php', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'load_deleted_albums' })
                    })
                ]);
                const albumsResult = await albumsResponse.json();
                const deletedResult = await deletedResponse.json();
                if (!albumsResponse.ok || !albumsResult.success) throw new Error('load albums failed');
                if (!deletedResponse.ok || !deletedResult.success) throw new Error('load deleted albums failed');

                state.savedAlbums = albumsResult.data.map(mapDatabaseAlbum);
                state.deletedAlbums = deletedResult.data.map(mapDatabaseAlbum);

                state.savedAlbums.forEach(album => {
                    if (!album.id) return;
                    const cachedMeta = readCachedAlbumMeta(String(album.id));
                    if (cachedMeta.name) album.name = cachedMeta.name;
                    if (cachedMeta.cover) album.cover = cachedMeta.cover;
                });

                renderSavedAlbums();
                renderDeletedAlbumsHistory();
                attachAlbumCoverObserver();
                queueVisibleAlbumMetadataRefresh();
            } catch (error) {
                console.warn('Không thể tải danh sách album từ database.', error);
            }
        }

        function queueVisibleAlbumMetadataRefresh() {
            if (albumMetadataRefreshInFlight) {
                albumMetadataRefreshQueued = true;
                return;
            }

            albumMetadataRefreshQueued = false;
            albumMetadataRefreshInFlight = true;
            requestAnimationFrame(() => {
                const token = ++albumMetadataRefreshToken;
                refreshVisibleAlbumMetadata(token)
                    .finally(() => {
                        albumMetadataRefreshInFlight = false;
                        if (albumMetadataRefreshQueued) {
                            albumMetadataRefreshQueued = false;
                            queueVisibleAlbumMetadataRefresh();
                        }
                    });
            });
        }

        async function refreshVisibleAlbumMetadata(token = albumMetadataRefreshToken) {
            const start = (state.savedAlbumPage - 1) * state.savedAlbumPageSize;
            const visibleAlbums = state.savedAlbums.slice(start, start + state.savedAlbumPageSize);
            if (!visibleAlbums.length || token !== albumMetadataRefreshToken) return;

            const priorityAlbums = visibleAlbums.slice(0, ALBUM_META_BATCH_SIZE);

            for (const album of priorityAlbums) {
                if (token !== albumMetadataRefreshToken || !album || !album.id) continue;
                const cachedMeta = readCachedAlbumMeta(String(album.id));
                if (!album.cover && cachedMeta.cover) album.cover = cachedMeta.cover;
                if (!album.name || /[?]/.test(album.name || '')) {
                    const cachedName = cachedMeta.name || album.name;
                    if (cachedName) album.name = cachedName;
                }

                if (album.cover && !/[?]/.test(album.name || '')) continue;

                try {
                    if (!album.name || /[?]/.test(album.name || '')) {
                        album.name = await getDriveFolderName(String(album.id), true);
                    }
                    if (!album.cover) {
                        album.cover = await getRandomDriveCover(String(album.id));
                    }
                } catch (error) {
                    // Keep the list responsive: no background flood.
                }
            }

            if (token !== albumMetadataRefreshToken) return;
            renderSavedAlbums();
            attachAlbumCoverObserver();
        }

        function mapDatabaseAlbum(album) {
            return {
                databaseId: Number(album.id),
                id: album.folder_id,
                name: normalizeAlbumName(album.album_name),
                cover: '',
                createdAt: album.created_at,
                deletedAt: album.deleted_at,
                allowSave: Boolean(album.allow_save)
            };
        }

        function normalizeAlbumName(value) {
            const name = String(value || '').trim();
            if (!name || !/[ÃÂÄÅÆâ€]/.test(name)) return name;
            try {
                const repaired = decodeURIComponent(escape(name));
                return repaired.includes('\ufffd') ? name : repaired;
            } catch (error) {
                return name;
            }
        }

        async function getRandomDriveCover(folderId) {
            const cacheKey = DRIVE_COVER_CACHE_PREFIX + folderId;
            try {
                const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
                if (cached && cached.savedAt > Date.now() - DRIVE_COVER_CACHE_TTL) {
                    return cached.url || '';
                }
            } catch (error) {
                localStorage.removeItem(cacheKey);
            }

            const response = await fetch(`photowedding/app.php?drive_proxy=list&folder_id=${encodeURIComponent(folderId)}&images_only=1&page_size=1`);
            if (!response.ok) throw new Error(`Google Drive cover error (${response.status})`);
            const result = await response.json();
            const files = Array.isArray(result.files) ? result.files : [];
            const url = files.length
                ? (files[0].thumbnailUrl || `https://lh3.googleusercontent.com/d/${encodeURIComponent(files[0].id)}=w320`)
                : '';
            try {
                localStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), url }));
            } catch (error) {
                // Ignore storage quota errors; the cover remains functional.
            }
            return url;
        }

        async function saveAlbumToDatabase(folderId, albumName, allowSave = false) {
            if (state.savedAlbums.some(album => album.id === folderId)) return;
            const response = await fetch('photowedding/app.php', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'save_album', album_name: albumName, folder_id: folderId, allow_save: allowSave })
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message || 'Không thể lưu album');
            await loadUserAlbums();
        }

        function getCurrentAlbumPermission() {
            const currentFolderId = (document.getElementById('folderId')?.value || '').trim();
            if (!currentFolderId || !isGuestSharedView()) return true;
            if (typeof window.__SHARED_ALBUM_ALLOW_SAVE__ === 'boolean') {
                return Boolean(window.__SHARED_ALBUM_ALLOW_SAVE__);
            }
            const album = state.savedAlbums.find(item => item.id === currentFolderId);
            return album ? Boolean(album.allowSave) : true;
        }

        function getSharedDownloadQuery() {
            const shareToken = new URLSearchParams(window.location.search).get('share') || '';
            return shareToken ? `&share_token=${encodeURIComponent(shareToken)}` : '';
        }

        function updateGuestPermissionStatus() {
            const status = document.getElementById('guestPermissionStatus');
            if (!status || !CONFIG.IS_SHARED_ALBUM) return;
            const allowed = Boolean(window.__SHARED_ALBUM_ALLOW_SAVE__);
            status.textContent = allowed ? '✅ Khách được lưu ảnh' : '🔒 Khách không được lưu ảnh';
            status.style.color = allowed ? 'var(--control-green)' : '#b42318';
        }

        function isGuestSharedView() {
            if (!CONFIG.IS_SHARED_ALBUM) return false;
            const currentUserId = Number((window.__APP_USER__ || {}).id || 0);
            return currentUserId !== CONFIG.SHARED_OWNER_USER_ID;
        }

        function ensureAlbumAllowsSave(actionName = 'lưu ảnh') {
            if (getCurrentAlbumPermission()) return true;
            showToast(`⚠️ Khách xem đang bị khóa ${actionName}. Khi nút ở OFF, khách không được lưu ảnh và không được chụp màn hình.`);
            return false;
        }

        function setScreenshotProtection(enabled) {
            document.body.classList.toggle('guest-screenshot-blocked', Boolean(enabled && isGuestSharedView() && !getCurrentAlbumPermission()));
        }

        let lastSharedPermissionCheckAt = 0;

        function startSharedPermissionPolling() {
            if (!isGuestSharedView() || sharedPermissionPollTimer) return;
            refreshSharedPermission(true);
            sharedPermissionPollTimer = window.setInterval(() => {
                if (!document.hidden) refreshSharedPermission(false);
            }, 60000);
        }

       async function refreshSharedPermission(force = false) {
    if (!isGuestSharedView()) return;
    const now = Date.now();
    if (!force && now - lastSharedPermissionCheckAt < 15000) return;
    lastSharedPermissionCheckAt = now;

    const sp = new URLSearchParams(window.location.search);
    const shareToken = sp.get('share') || '';
    const shareSlug = sp.get('a') || sp.get('s') || '';
    const shareKey = String(window.__SHARED_ALBUM_BOOTSTRAP__?.p || '').trim();

    if (!shareToken && !shareSlug && !shareKey) return;

    try {
        const response = await fetch('photowedding/app.php', {
            method: 'POST',
            cache: 'no-store',
            headers: {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache'
            },
            body: JSON.stringify({
                action: 'get_share_permission',
                share_token: shareToken,
                share_slug: shareSlug,
                share_key: shareKey
            })
        });

        const result = await response.json();

        if (!response.ok || !result.success) return;

     const previousPermission = Boolean(window.__SHARED_ALBUM_ALLOW_SAVE__);
window.__SHARED_ALBUM_ALLOW_SAVE__ = Boolean(result.allow_save);
updateGuestPermissionStatus();
setScreenshotProtection(!window.__SHARED_ALBUM_ALLOW_SAVE__);
updateLightboxDownloadAvailability();

if (result.album_name && String(result.album_name).trim() && String(result.album_name).trim() !== CONFIG.ALBUM_NAME) {
    CONFIG.ALBUM_NAME = String(result.album_name).trim();
    setActiveAlbumName(CONFIG.ALBUM_NAME);
}
if (result.studio && typeof result.studio === 'object') {
    applySharedStudioBranding({
        name: result.studio.name,
        logo: result.studio.logo,
        phone: result.studio.phone,
        slug: result.studio.slug,
        albumName: CONFIG.ALBUM_NAME
    });
}

// Chỉ thông báo khi chuyển từ OFF → ON
if (!previousPermission && window.__SHARED_ALBUM_ALLOW_SAVE__) {
    showToast('Chức năng này hoạt động tốt trên Safari Điện thoại.');
}

    } catch (error) {
        console.warn(
            'Không thể đồng bộ quyền lưu ảnh của link chia sẻ.',
            error
        );
    }
}

        async function updateAlbumSavePermission(albumId, allowSave) {
            const response = await fetch('photowedding/app.php', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'update_album_permission', album_id: albumId, allow_save: allowSave })
            });
            const result = await response.json();
            if (!response.ok || !result.success) {
                throw new Error(result.message || 'Không thể cập nhật quyền lưu ảnh');
            }
            const album = state.savedAlbums.find(item => Number(item.databaseId) === Number(albumId));
            if (album) album.allowSave = Boolean(result.allow_save);
            if (isGuestSharedView() && (document.getElementById('folderId')?.value || '').trim() === (album?.id || '')) {
                const toolbarButtons = document.querySelectorAll('#toolbarZipBtn, #toolbarCopyBtn, #toolbarExportBtn');
                toolbarButtons.forEach(button => {
                    button.disabled = !allowSave;
                    button.style.opacity = allowSave ? '1' : '0.5';
                    button.title = allowSave ? '' : 'Album đang bị khóa lưu ảnh';
                });
            }
            return result;
        }

        let guestHeroSlideTimer = null;
        let guestHeroItems = [];
        let guestHeroActiveIdx = 0;

        function pickHeroHighlightPhotos(photos, maxItems = 6) {
            if (!Array.isArray(photos) || !photos.length) return [];
            if (photos.length <= maxItems) return [...photos];
            const picked = [];
            const seenIds = new Set();
            const step = (photos.length - 1) / (maxItems - 1);
            for (let i = 0; i < maxItems; i += 1) {
                const candidate = photos[Math.round(i * step)];
                if (candidate && !seenIds.has(String(candidate.id))) {
                    seenIds.add(String(candidate.id));
                    picked.push(candidate);
                }
            }
            return picked;
        }

        function openHeroPhotoInLightbox(photo) {
            if (!photo) return;
            let idx = state.displayPhotos.findIndex(item => String(item.id) === String(photo.id));
            if (idx < 0) {
                state.currentFilter = 'all';
                state.currentCategory = 'all';
                state.searchQuery = '';
                document.querySelectorAll('.filter-btn').forEach(b => b.classList.toggle('active', b.dataset.filter === 'all'));
                document.querySelectorAll('.stat-item').forEach(b => b.classList.toggle('active', b.dataset.filter === 'all'));
                applyFilters();
                idx = state.displayPhotos.findIndex(item => String(item.id) === String(photo.id));
            }
            if (idx >= 0) openLightbox(idx);
        }

        function setActiveGuestHeroSlide(index) {
            if (!guestHeroItems.length) return;
            const safeIdx = ((index % guestHeroItems.length) + guestHeroItems.length) % guestHeroItems.length;
            guestHeroActiveIdx = safeIdx;
            const photo = guestHeroItems[safeIdx];
            const mainImg = document.getElementById('guestHeroMainImg');
            if (mainImg && photo) {
                mainImg.classList.add('is-switching');
                mainImg.alt = photo.name || 'Ảnh nổi bật album';
                if (window.PhotoSelectAPI?.bindDriveImage) {
                    window.PhotoSelectAPI.bindDriveImage(mainImg, photo, 'full');
                } else {
                    mainImg.referrerPolicy = 'no-referrer';
                    mainImg.src = photo.url || photo.thumbnail;
                }
                window.setTimeout(() => mainImg.classList.remove('is-switching'), 260);
            }
            document.querySelectorAll('#guestHeroStrip .guest-hero-thumb-btn').forEach((btn, i) => {
                btn.classList.toggle('is-active', i === safeIdx);
                btn.setAttribute('aria-current', i === safeIdx ? 'true' : 'false');
            });
        }

        function restartGuestHeroAutoPlay() {
            if (guestHeroSlideTimer) {
                window.clearInterval(guestHeroSlideTimer);
                guestHeroSlideTimer = null;
            }
            if (guestHeroItems.length <= 1 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            guestHeroSlideTimer = window.setInterval(() => {
                setActiveGuestHeroSlide(guestHeroActiveIdx + 1);
            }, 5000);
        }

        function updateGuestHeroMetaText(photoCount = state.photos.length) {
            const metaEl = document.getElementById('guestHeroMeta');
            if (!metaEl) return;
            const actionCopy = getCurrentAlbumPermission()
                ? 'Chạm ❤️ để gửi ảnh đã chọn cho Studio hoặc tải nhanh về'
                : 'Chạm ❤️ để gửi ảnh đã chọn cho Studio';
            metaEl.textContent = `${photoCount} khoảnh khắc · ${actionCopy}`;
        }

        function renderGuestHeroShowcase(photos) {
            const section = document.getElementById('customerAlbumHeaderSection');
            const strip = document.getElementById('guestHeroStrip');
            const stripWrap = document.getElementById('guestHeroStripWrap');
            const studioPill = document.getElementById('guestHeroStudioPill');
            const mainImg = document.getElementById('guestHeroMainImg');
            const openBtn = document.getElementById('guestHeroOpenLightboxBtn');
            const showcase = document.getElementById('guestHeroShowcase');
            if (!section || !strip || !CONFIG.IS_SHARED_ALBUM) return;

            applySharedStudioBranding();

            if (!Array.isArray(photos) || !photos.length) {
                section.classList.remove('has-hero-media');
                if (stripWrap) stripWrap.hidden = true;
                return;
            }

            guestHeroItems = pickHeroHighlightPhotos(photos, 6);
            section.classList.add('has-hero-media');
            updateGuestHeroMetaText(photos.length);

            strip.replaceChildren();
            if (stripWrap) stripWrap.hidden = guestHeroItems.length <= 1;

            guestHeroItems.forEach((photo, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `guest-hero-thumb-btn${idx === 0 ? ' is-active' : ''}`;
                btn.setAttribute('role', 'listitem');
                btn.title = photo.name || `Ảnh nổi bật #${idx + 1}`;
                btn.setAttribute('aria-label', `Xem ảnh bìa ${photo.name || idx + 1}`);
                const thumbImg = document.createElement('img');
                thumbImg.referrerPolicy = 'no-referrer';
                thumbImg.alt = photo.name || `Ảnh #${idx + 1}`;
                thumbImg.loading = 'eager';
                thumbImg.decoding = 'async';
                if (window.PhotoSelectAPI?.bindDriveImage) {
                    window.PhotoSelectAPI.bindDriveImage(thumbImg, photo, 'thumb');
                } else {
                    thumbImg.src = photo.thumbnail;
                }
                btn.appendChild(thumbImg);
                btn.addEventListener('click', () => {
                    if (guestHeroActiveIdx === idx) {
                        openHeroPhotoInLightbox(photo);
                    } else {
                        setActiveGuestHeroSlide(idx);
                        restartGuestHeroAutoPlay();
                    }
                });
                strip.appendChild(btn);
            });

            if (mainImg && !mainImg.dataset.heroClickBound) {
                mainImg.dataset.heroClickBound = '1';
                mainImg.addEventListener('click', () => openHeroPhotoInLightbox(guestHeroItems[guestHeroActiveIdx]));
            }
            if (openBtn && !openBtn.dataset.heroClickBound) {
                openBtn.dataset.heroClickBound = '1';
                openBtn.addEventListener('click', () => openHeroPhotoInLightbox(guestHeroItems[guestHeroActiveIdx]));
            }
            if (showcase && !showcase.dataset.heroHoverBound) {
                showcase.dataset.heroHoverBound = '1';
                showcase.addEventListener('mouseenter', () => {
                    if (guestHeroSlideTimer) {
                        window.clearInterval(guestHeroSlideTimer);
                        guestHeroSlideTimer = null;
                    }
                });
                showcase.addEventListener('mouseleave', () => restartGuestHeroAutoPlay());
            }

            setActiveGuestHeroSlide(0);
            restartGuestHeroAutoPlay();
        }

        function setActiveAlbumName(name) {
            const customerAlbumTitle = document.getElementById('customerAlbumTitle');
            if (customerAlbumTitle) customerAlbumTitle.textContent = name;
            if (CONFIG.IS_SHARED_ALBUM && name) {
                const brandName = normalizeSharedStudioName(CONFIG.OWNER_NAME);
                document.title = `${name} — ${brandName}`;
            }
        }

        async function getDriveFolderName(folderId, forceRefresh = false) {
            const fallback = 'Album ' + folderId.substring(0, 8);
            let albumNames = {};
            try {
                albumNames = JSON.parse(localStorage.getItem(ALBUM_NAMES_KEY) || '{}');
                if (!forceRefresh && albumNames[folderId]) {
                    const cachedName = normalizeAlbumName(albumNames[folderId]);
                    albumNames[folderId] = cachedName;
                    localStorage.setItem(ALBUM_NAMES_KEY, JSON.stringify(albumNames));
                    return cachedName;
                }
            } catch (error) {
                console.warn('Không thể đọc tên album đã lưu.', error);
            }

            try {
                const response = await fetch(`photowedding/app.php?drive_proxy=meta&folder_id=${encodeURIComponent(folderId)}`);
                const result = await response.json().catch(() => null);
                if (!response.ok || result?.error) {
                    const err = new Error(result?.error?.message || `Google Drive API error (${response.status})`);
                    err.code = result?.error?.code || (response.status === 404 ? 'DRIVE_NOT_FOUND' : (response.status === 403 || response.status === 401 ? 'DRIVE_FORBIDDEN' : 'DRIVE_ERROR'));
                    err.status = Number(result?.error?.status || response.status || 400);
                    throw err;
                }
                const name = typeof result?.name === 'string' && result.name.trim() !== ''
                    ? normalizeAlbumName(result.name)
                    : fallback;
                albumNames[folderId] = name;
                localStorage.setItem(ALBUM_NAMES_KEY, JSON.stringify(albumNames));
                return name;
            } catch (error) {
                console.warn('Không thể lấy tên thư mục Google Drive.', error);
                if (error?.code) throw error;
                throw new Error('Google Drive không thể truy cập. Kiểm tra GOOGLE_API_KEY, quyền chia sẻ folder và định dạng folder ID.');
            }
        }

        function getSavedAlbumPageCount() {
            return Math.max(1, Math.ceil(state.savedAlbums.length / state.savedAlbumPageSize));
        }

        function renderSavedAlbumPagination(totalPages) {
            const pager = document.getElementById('savedAlbumsPagination');
            if (!pager) return;
            if (totalPages <= 1) {
                pager.innerHTML = '';
                return;
            }

            const prevDisabled = state.savedAlbumPage <= 1 ? 'disabled' : '';
            const nextDisabled = state.savedAlbumPage >= totalPages ? 'disabled' : '';
            const pageButtons = Array.from({ length: totalPages }, (_, index) => {
                const pageNumber = index + 1;
                const activeClass = pageNumber === state.savedAlbumPage ? 'active' : '';
                return `<button type="button" class="saved-album-page-btn ${activeClass}" data-page="${pageNumber}" ${pageNumber === state.savedAlbumPage ? 'aria-current="page"' : ''}>${pageNumber}</button>`;
            }).join('');

            pager.innerHTML = `
                <button type="button" class="saved-album-page-btn" data-page="prev" ${prevDisabled} aria-label="Trang trước">‹</button>
                ${pageButtons}
                <button type="button" class="saved-album-page-btn" data-page="next" ${nextDisabled} aria-label="Trang sau">›</button>
            `;

            pager.querySelectorAll('.saved-album-page-btn').forEach(button => {
                button.addEventListener('click', () => {
                    const target = button.dataset.page;
                    if (!target || button.disabled) return;
                    if (target === 'prev') {
                        state.savedAlbumPage = Math.max(1, state.savedAlbumPage - 1);
                    } else if (target === 'next') {
                        state.savedAlbumPage = Math.min(totalPages, state.savedAlbumPage + 1);
                    } else {
                        state.savedAlbumPage = Number(target) || state.savedAlbumPage;
                    }
                    renderSavedAlbums();
                    refreshVisibleAlbumMetadata();
                });
            });
        }

        function renderSavedAlbums() {
            const list = document.getElementById('savedAlbumsList');
            const currentAlbumId = (document.getElementById('folderId')?.value || '').trim();
            const totalPages = getSavedAlbumPageCount();

            state.savedAlbumPage = Math.min(Math.max(1, state.savedAlbumPage), totalPages);

            const start = (state.savedAlbumPage - 1) * state.savedAlbumPageSize;
            const pageAlbums = state.savedAlbums.slice(start, start + state.savedAlbumPageSize);

            list.innerHTML = `
                ${pageAlbums.map(album => `
                <div class="saved-album-item ${currentAlbumId === album.id ? 'active' : ''}" aria-current="${currentAlbumId === album.id ? 'true' : 'false'}" onclick="selectSavedAlbum('${album.id}')">
                    <div class="saved-album-visual">
                        <div class="saved-album-thumb" data-album-id="${String(album.id)}">
                            ${album.cover ? `<img src="${album.cover}" referrerpolicy="no-referrer" loading="lazy" decoding="async" alt="${String(album.name || 'Album').replace(/"/g, '&quot;')}">` : '<div style="display:flex;align-items:center;justify-content:center;height:100%;">📁</div>'}
                        </div>
                        <span class="saved-album-badge">Bìa</span>
                        <span class="saved-album-time">${formatSavedAlbumDate(album.createdAt)}</span>
                    </div>
                    <div class="saved-album-meta">
                        <strong>${album.name}</strong>
                        <div class="saved-album-permission-row">
                            <span class="saved-album-permission-status">${album.allowSave ? '✅ Khách được lưu' : '🔒 Khách không được lưu'}</span>
                            <button class="saved-album-share-btn" type="button" data-album-id="${album.id}" data-album-name="${String(album.name).replace(/"/g, '&quot;')}" data-tooltip="Chia sẻ album">🔗</button>
                            <div class="saved-album-permission">
                                <button
                                    type="button"
                                    class="album-toggle saved-album-toggle"
                                    data-album-id="${album.id}"
                                    data-album-database-id="${album.databaseId}"
                                    aria-label="Khách được lưu ảnh trong album ${String(album.name).replace(/"/g, '&quot;')}"
                                    aria-checked="${album.allowSave ? 'true' : 'false'}"
                                    data-tooltip="${album.allowSave ? 'Bật quyền lưu ảnh' : 'Tắt quyền lưu ảnh'}"
                                >
                                    <span class="slider"></span>
                                    <span class="toggle-label">${album.allowSave ? 'ON' : 'OFF'}</span>
                                </button>
                            </div>
                        </div>
                    </div>
                    <input type="checkbox" class="saved-album-select" data-database-id="${album.databaseId}" onclick="event.stopPropagation()">
                </div>
            `).join('')}`;

            renderSavedAlbumPagination(totalPages);

            list.querySelectorAll('.saved-album-share-btn').forEach(button => {
                button.addEventListener('click', (event) => {
                    event.stopPropagation();
                    shareSavedAlbum(button.dataset.albumId, button.dataset.albumName || 'Album');
                });
            });

            list.querySelectorAll('.saved-album-toggle').forEach(toggle => {
                toggle.addEventListener('click', async (event) => {
                    event.stopPropagation();
                    const databaseId = Number(toggle.dataset.albumDatabaseId || 0);
                    const nextState = toggle.getAttribute('aria-checked') !== 'true';
                    toggle.setAttribute('aria-checked', String(nextState));
                    const label = toggle.querySelector('.toggle-label');
                    if (label) label.textContent = nextState ? 'ON' : 'OFF';
                    toggle.setAttribute('data-tooltip', nextState ? 'Bật quyền lưu ảnh' : 'Tắt quyền lưu ảnh');
                    const permissionToast = nextState
                        ? '✅ Đã mở quyền lưu ảnh cho khách'
                        : '🔒 Đã khóa quyền lưu ảnh cho khách';
                    showToast(permissionToast);
                    if (nextState) {
                        setTimeout(() => showToast('Chức năng này hoạt động tốt trên Safari Điện thoại.'), 350);
                    }
                    try {
                        await updateAlbumSavePermission(databaseId, nextState);
                        const match = state.savedAlbums.find(item => Number(item.databaseId) === Number(databaseId));
                        if (match) match.allowSave = nextState;
                        const permissionStatus = toggle.closest('.saved-album-item')?.querySelector('.saved-album-permission-status');
                        if (permissionStatus) permissionStatus.textContent = nextState ? '✅ Khách được lưu' : '🔒 Khách không được lưu';
                        if (isGuestSharedView() && (document.getElementById('folderId')?.value || '').trim() === (match?.id || '')) {
                            const toolbarButtons = document.querySelectorAll('#toolbarZipBtn, #toolbarCopyBtn, #toolbarExportBtn');
                            toolbarButtons.forEach(button => {
                                button.disabled = !nextState;
                                button.style.opacity = nextState ? '1' : '0.5';
                                button.title = nextState ? '' : 'Album đang bị khóa lưu ảnh';
                            });
                        }
                    } catch (error) {
                        const previousState = !nextState;
                        toggle.setAttribute('aria-checked', String(previousState));
                        toggle.setAttribute('data-tooltip', previousState ? 'Bật quyền lưu ảnh' : 'Tắt quyền lưu ảnh');
                        if (label) label.textContent = previousState ? 'ON' : 'OFF';
                        showToast(error.message || 'Không thể cập nhật quyền lưu ảnh');
                    }
                });
            });
        }

        async function addAlbumFromCard(event) {
            event.preventDefault();
            event.stopPropagation();

            const input = document.getElementById('savedAlbumAddInput');
            const submitButton = event.currentTarget.querySelector('button[type="submit"]');
            const link = input?.value.trim() || '';
            if (!link) return;

            document.getElementById('folderLink').value = link;
            submitButton.disabled = true;
            try {
                await saveConfig();
                if (input) input.value = '';
            } finally {
                submitButton.disabled = false;
            }
        }

        function parseDatabaseTimestamp(value) {
            const timestamp = String(value || '').trim();
            if (!timestamp) return null;
            const isoTimestamp = timestamp.includes('T') ? timestamp : timestamp.replace(' ', 'T');
            const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTimestamp);
            const date = new Date(hasTimezone ? isoTimestamp : `${isoTimestamp}Z`);
            return Number.isNaN(date.getTime()) ? null : date;
        }

        function formatVietnamDateTime(value, includeSeconds = false) {
            const date = parseDatabaseTimestamp(value);
            if (!date) return String(value || '');
            const parts = new Intl.DateTimeFormat('vi-VN', {
                timeZone: 'Asia/Ho_Chi_Minh',
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                ...(includeSeconds ? { second: '2-digit' } : {})
            }).formatToParts(date).reduce((result, part) => {
                result[part.type] = part.value;
                return result;
            }, {});
            const seconds = includeSeconds ? `:${parts.second}` : '';
            return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}${seconds}`;
        }

        function formatSavedAlbumDate(value) {
            return value ? formatVietnamDateTime(value) : 'Chưa có thời gian';
        }

        function shareSavedAlbum(id, albumName) {
            document.getElementById('folderId').value = id;
            CONFIG.DRIVE_FOLDER_ID = id;
            localStorage.setItem('driveFolderId', id);
            if (albumName) setActiveAlbumName(albumName);
            renderSavedAlbums();
            shareAlbum();
        }

async function selectSavedAlbum(id) {
    document.getElementById('folderId').value = id;
    CONFIG.DRIVE_FOLDER_ID = id;
    localStorage.setItem('driveFolderId', id);
    
    const album = state.savedAlbums.find(item => item.id === id);
    if (album) setActiveAlbumName(album.name);
    
    renderSavedAlbums();
    
    // XÓA CACHE TẠM CỦA ALBUM NÀY ĐỂ BẮT BUỘC TẢI MỚI HOÀN TOÀN TỪ DRIVE
    sessionStorage.removeItem(PHOTO_CACHE_PREFIX + id);
    
    // GỌI TẢI LẠI TOÀN BỘ ẢNH VÀ DỮ LIỆU MỚI NHẤT
    await loadPhotos();
}
        async function deleteSelectedAlbums() {
            const checked = [...document.querySelectorAll('.saved-album-select:checked')].map(c => Number(c.dataset.databaseId));
            if (!checked.length) return;
            await Promise.all(checked.map(albumId => fetch('photowedding/app.php', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'delete_album', album_id: albumId })
            })));
            document.querySelector('.saved-albums').classList.remove('delete-mode');
            document.getElementById('deletedAlbumsHistory').classList.add('visible');
            await loadUserAlbums();
            showToast('✅ Đã xóa các album đã chọn');
        }

        function renderDeletedAlbumsHistory() {
            const history = document.getElementById('deletedAlbumsHistory');
            if (!state.deletedAlbums.length) {
                history.innerHTML = '<p style="color:var(--secondary);font-size:0.78rem;">Chưa có album nào đã xóa.</p>';
                return;
            }
            history.innerHTML = state.deletedAlbums.map(album => `
                <div class="deleted-album-item">
                    <div class="deleted-album-meta">
                        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${album.name}</span>
                        <small class="deleted-album-expiry">Xóa vĩnh viễn ngày ${formatDeletedAlbumDate(album.deletedAt)}</small>
                    </div>
                    <button class="album-management-btn" type="button" data-restore-album="${album.databaseId}">Khôi phục</button>
                </div>
            `).join('');
            history.querySelectorAll('[data-restore-album]').forEach(button => {
                button.addEventListener('click', () => restoreDeletedAlbum(button.dataset.restoreAlbum));
            });
        }

        function formatDeletedAlbumDate(deletedAt) {
            const date = parseDatabaseTimestamp(deletedAt);
            if (!date) return String(deletedAt || '');
            return formatVietnamDateTime(new Date(date.getTime() + DELETED_ALBUM_TTL));
        }

        async function restoreDeletedAlbum(id) {
            const response = await fetch('photowedding/app.php', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'restore_album', album_id: Number(id) })
            });
            const result = await response.json();
            if (!response.ok || !result.success) {
                showToast('❌ Không thể khôi phục album');
                return;
            }
            await loadUserAlbums();
            showToast('✅ Đã khôi phục album');
        }

        async function loadPhotos() {
            const folderId = CONFIG.DRIVE_FOLDER_ID;
            const cacheKey = PHOTO_CACHE_PREFIX + folderId;
            const loadVersion = ++albumLoadVersion;
            updateLightboxDownloadAvailability();
            state.photos = [];
            state.displayPhotos = [];
            state.selectedPhotos = new Set();
            state.commentCounts = {};
            allPhotoComments = null;
            state.currentFilter = 'all';
            state.currentCategory = 'all';
            state.currentSort = 'default';
            state.searchQuery = '';
            document.getElementById('searchInput').value = '';
            document.getElementById('categorySelect').value = 'all';
            document.getElementById('albumCategoryNav').classList.remove('visible');
            document.getElementById('sortSelect').value = 'default';
            document.querySelectorAll('.filter-btn, .stat-item').forEach(element => {
                element.classList.toggle('active', element.dataset.filter === 'all');
            });
            document.getElementById('toolbar').style.display = 'none';
            document.getElementById('statistics').style.display = 'none';
            document.getElementById('emptyState').style.display = 'none';
            updateStats();
            document.getElementById('loadingText').style.display = 'block';
            document.getElementById('photoGrid').style.display = 'none';

            try {
                const albumName = await getDriveFolderName(folderId);
                if (loadVersion !== albumLoadVersion) return;
                setActiveAlbumName(albumName);

                const deviceWidth = window.innerWidth;
                const thumbnailSize = deviceWidth <= 600 ? 180 : (deviceWidth <= 1024 ? 320 : 640);
                const files = await loadDriveImagesRecursively(folderId, new Set(), albumName);
                if (loadVersion !== albumLoadVersion) return;

                state.photos = files.map((f, idx) => ({
                    id: f.id,
                    orderNumber: idx + 1,
                    name: f.name,
                    category: f.category || albumName,
                    folderPath: f.folderPath || [],
                    modifiedTime: f.modifiedTime,
                    size: Number(f.size || 0),
                    webContentLink: f.webContentLink || '',
                    thumbnailLink: f.thumbnailLink || '',
                    thumbnailUrl: f.thumbnailUrl || '',
                    fullUrl: f.fullUrl || '',
                    thumbnail: f.thumbnailUrl || `https://lh3.googleusercontent.com/d/${encodeURIComponent(f.id)}=w${thumbnailSize}`,
                    url: f.fullUrl || `https://lh3.googleusercontent.com/d/${encodeURIComponent(f.id)}=w2048`
                }));
                try {
                    sessionStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), photos: state.photos }));
                } catch (cacheError) {
                    console.warn('Không thể lưu cache danh sách ảnh.', cacheError);
                }

                if (loadVersion !== albumLoadVersion) return;
                if (state.photos.length === 0) {
                    document.getElementById('toolbar').style.display = 'none';
                    document.getElementById('statistics').style.display = 'none';
                    document.getElementById('photoGrid').style.display = 'none';
                    const emptyEl = document.getElementById('emptyState');
                    if (emptyEl) {
                        emptyEl.style.display = 'block';
                        emptyEl.innerHTML = `
                            <div style="max-width:520px;margin:2.5rem auto;padding:2rem 1.5rem;text-align:center;border-radius:18px;background:var(--surface-soft,rgba(0,0,0,0.03));border:1.5px dashed var(--border,#ccc);">
                                <div style="font-size:2.4rem;margin-bottom:.6rem;">📂</div>
                                <h3 style="margin:0 0 .5rem;font-size:1.15rem;">Album hiện chưa có ảnh</h3>
                                <p style="margin:0;font-size:.9rem;line-height:1.6;opacity:.8;">Thư mục Google Drive của album này hiện đang trống hoặc toàn bộ ảnh đã bị xóa. Vui lòng liên hệ Studio để cập nhật ảnh mới.</p>
                            </div>
                        `;
                    }
                    showToast('📂 Album hiện chưa có ảnh nào trên Google Drive.');
                    return;
                }

                populateCategorySelect();
                applyFilters();
                updateStats();
                renderGuestHeroShowcase(state.photos);
                document.getElementById('toolbar').style.display = 'flex';
                document.getElementById('statistics').style.display = 'grid';
                updateLightboxDownloadAvailability();
                showToast(`✅ Đã đồng bộ ${state.photos.length} ảnh từ Google Drive`);
                
                // Đồng bộ và đếm chính xác bình luận cho đúng album hiện tại
                loadAllAlbumComments(loadVersion);

                sharedSelectionsReady = loadSharedSelections(folderId, loadVersion).then(() => {
                    if (loadVersion !== albumLoadVersion) return;
                    applyFilters();
                    updateStats();
                });
            } catch (err) {
                console.error(err);
                try { sessionStorage.removeItem(cacheKey); } catch {}
                if (loadVersion !== albumLoadVersion) return;
                state.photos = [];
                document.getElementById('toolbar').style.display = 'none';
                document.getElementById('statistics').style.display = 'none';
                document.getElementById('photoGrid').style.display = 'none';
                const isNotFound = err?.code === 'DRIVE_NOT_FOUND' || err?.status === 404;
                const isForbidden = err?.code === 'DRIVE_FORBIDDEN' || err?.status === 403;
                const icon = isNotFound ? '🗑️📁' : (isForbidden ? '🔒📁' : '⚠️📁');
                const heading = isNotFound
                    ? 'Album đã bị xóa trên Google Drive'
                    : (isForbidden ? 'Không có quyền xem album này' : 'Không thể tải album từ Google Drive');
                const detail = isNotFound
                    ? 'Thư mục Google Drive chứa album ảnh này đã bị xóa hoặc không còn tồn tại. Hệ thống không thể hiển thị ảnh — vui lòng liên hệ Studio để được cấp lại đường link mới.'
                    : (isForbidden
                        ? 'Thư mục Google Drive của album hiện đang ở chế độ riêng tư hoặc đã tắt quyền chia sẻ. Vui lòng liên hệ Studio mở lại quyền xem.'
                        : (err?.message || 'Không thể kết nối tới Google Drive. Vui lòng thử tải lại trang hoặc liên hệ Studio.'));
                const emptyEl = document.getElementById('emptyState');
                if (emptyEl) {
                    emptyEl.style.display = 'block';
                    emptyEl.innerHTML = `
                        <div style="max-width:560px;margin:2.5rem auto;padding:2.2rem 1.6rem;text-align:center;border-radius:18px;background:var(--surface-soft,rgba(0,0,0,0.03));border:1.5px dashed ${isNotFound ? '#ef4444' : 'var(--border,#ccc)'};">
                            <div style="font-size:2.5rem;margin-bottom:.7rem;">${icon}</div>
                            <h3 style="margin:0 0 .6rem;font-size:1.2rem;color:${isNotFound ? '#dc2626' : 'inherit'};">${heading}</h3>
                            <p style="margin:0 0 1.25rem;font-size:.92rem;line-height:1.65;opacity:.85;">${detail}</p>
                            <button type="button" onclick="window.location.reload()" style="padding:.65rem 1.35rem;border-radius:10px;border:none;background:var(--primary,#111827);color:#fff;font-weight:600;cursor:pointer;">🔄 Kiểm tra lại</button>
                        </div>
                    `;
                }
                showDriveConfigError(heading, err);
            } finally {
                if (loadVersion === albumLoadVersion) {
                    document.getElementById('loadingText').style.display = 'none';
                }
            }
        }

        async function loadAllAlbumComments(loadVersion = albumLoadVersion) {
            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'load_all_comments' })
                });
                const result = await response.json();
                if (!response.ok || !result.success) return;
                if (loadVersion !== albumLoadVersion) return;
                
                allPhotoComments = result.data || [];
                // Tập hợp tất cả ID ảnh trong album đang mở
                const photoIdsInCurrentAlbum = new Set(state.photos.map(p => String(p.id)));

                // Tính toán số lượng bình luận CHỈ cho các ảnh thuộc album này
                const counts = {};
                let totalAlbumComments = 0;

                allPhotoComments.forEach(item => {
                    const pid = String(item.photo_id);
                    if (photoIdsInCurrentAlbum.has(pid)) {
                        counts[pid] = (counts[pid] || 0) + 1;
                        totalAlbumComments += 1;
                    }
                });

                state.commentCounts = counts;

                // Cập nhật lên thanh thống kê cho đúng album hiện tại
                const statCommentsEl = document.getElementById('statComments');
                if (statCommentsEl) {
                    statCommentsEl.textContent = totalAlbumComments;
                }

                // Cập nhật số đếm lên từng ảnh đang hiển thị
                state.photos.forEach(photo => {
                    updatePhotoCommentBadge(photo.id, counts[photo.id] || 0);
                });
            } catch (error) {
                console.warn('Không thể tải toàn bộ bình luận album.', error);
            }
        }

        function isAcceptedDriveImageFile(file) {
            const mimeType = String(file?.mimeType || '').toLowerCase();
            const fileName = String(file?.name || '').toLowerCase();
            if (mimeType.startsWith('image/')) return true;
            if (mimeType === 'application/octet-stream' || mimeType === 'image/x-raw' || mimeType === 'application/x-raw-image') return true;
            return /\.(3fr|arw|avif|bay|bmp|braw|cap|cin|cr2|cr3|crw|dcr|dib|dng|erf|exr|fff|gif|heic|heif|heifs|heix|hif|iiq|jpeg|jpg|jpe|jp2|j2k|k25|kdc|mef|mos|mrw|nef|nrw|orf|pbm|pcx|pef|png|psd|raf|raw|rle|rw2|rwl|sr2|srf|srw|svg|tga|tif|tiff|webp|x3f)$/i.test(fileName);
        }

        async function loadDriveImagesRecursively(folderId, visitedFolders = new Set(), albumName = '', folderPath = []) {
            if (visitedFolders.has(folderId)) return [];
            visitedFolders.add(folderId);

            const entries = [];
            let pageToken = '';
            do {
                const token = pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : '';
                const response = await fetch(`photowedding/app.php?drive_proxy=list&folder_id=${encodeURIComponent(folderId)}${token}`);
                const result = await response.json().catch(() => null);
                if (!response.ok || result?.error) {
                    const err = new Error(result?.error?.message || `Không thể tải dữ liệu Google Drive (${response.status}).`);
                    err.code = result?.error?.code || (response.status === 404 ? 'DRIVE_NOT_FOUND' : (response.status === 403 || response.status === 401 ? 'DRIVE_FORBIDDEN' : 'DRIVE_ERROR'));
                    err.status = Number(result?.error?.status || response.status || 400);
                    throw err;
                }
                entries.push(...(result?.files || []));
                pageToken = result?.nextPageToken || '';
            } while (pageToken);

            const images = entries
                .filter(entry => isAcceptedDriveImageFile(entry))
                .map(image => ({
                    ...image,
                    category: folderPath.length ? folderPath.join(' / ') : albumName,
                    folderPath: [...folderPath]
                }));
            const folders = entries.filter(entry => entry.mimeType === 'application/vnd.google-apps.folder');
            const nestedImages = await Promise.all(folders.map(folder => (
                    loadDriveImagesRecursively(folder.id, visitedFolders, albumName, [...folderPath, folder.name])
            )));
            return images.concat(...nestedImages);
        }

        function populateCategorySelect() {
            const select = document.getElementById('categorySelect');
            const categories = [...new Set(state.photos.map(photo => photo.category).filter(Boolean))];
            select.replaceChildren(new Option('Tất cả nhóm', 'all'));
            categories.forEach(category => select.add(new Option(category, category)));
            select.value = 'all';
            state.currentCategory = 'all';
            populateCategoryNav(categories);
        }










        function populateCategoryNav(categories) {
            const nav = document.getElementById('albumCategoryNav');
            nav.replaceChildren();
            if (categories.length < 2) {
                nav.classList.remove('visible');
                return;
            }

            const allCategories = ['all', ...categories];
            allCategories.forEach(category => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'album-category-btn' + (category === state.currentCategory ? ' active' : '');
                button.dataset.category = category;

                const count = category === 'all' 
                    ? state.photos.length 
                    : state.photos.filter(p => p.category === category).length;

                // Lấy phần tên thư mục cuối cùng sau dấu '/'
                const cleanName = category === 'all' ? 'Tất cả' : category.split('/').pop().trim();
                button.textContent = `${cleanName} (${count})`;
                button.title = `${cleanName} (${count})`;

                button.addEventListener('click', () => setCategoryFilter(category));
                nav.appendChild(button);
            });
            nav.classList.add('visible');
        }
        function setCategoryFilter(category) {
            state.currentCategory = category;
            document.getElementById('categorySelect').value = category;
            document.querySelectorAll('.album-category-btn').forEach(button => {
                button.classList.toggle('active', button.dataset.category === category);
            });
            applyFilters();
            updateStats();

            // Nếu bảng danh sách bình luận đang mở thì cập nhật lại theo đúng thư mục vừa chọn
            const panel = document.getElementById('commentSummaryPanel');
            if (panel && panel.classList.contains('open') && allPhotoComments) {
                renderCommentSummary(allPhotoComments);
            }
        }

        function renderPhotoGrid() {
            const grid = document.getElementById('photoGrid');
            const renderVersion = ++photoRenderVersion;
            if (!state.displayPhotos.length) {
                grid.style.display = 'none';
                const emptyEl = document.getElementById('emptyState');
                const titleEl = document.getElementById('emptyStateTitle');
                const descEl = document.getElementById('emptyStateDesc');
                const resetBtn = document.getElementById('resetAllFiltersBtn');
                const hasAnyFilter = Boolean(
                    state.searchQuery
                    || state.currentFilter !== 'all'
                    || state.currentCategory !== 'all'
                );
                if (titleEl && descEl) {
                    if (state.searchQuery) {
                        titleEl.textContent = `Không tìm thấy ảnh khớp “${state.searchQuery}”`;
                        descEl.textContent = 'Thử tìm số thứ tự khác (VD: 5 hoặc #12) hoặc xóa ô tìm kiếm.';
                    } else if (state.currentFilter === 'selected') {
                        titleEl.textContent = 'Chưa có ảnh nào được chọn ❤️';
                        descEl.textContent = 'Chạm biểu tượng trái tim trên ảnh để thêm vào danh sách yêu thích.';
                    } else if (state.currentFilter === 'unselected') {
                        titleEl.textContent = 'Bạn đã chọn hết ảnh trong mục này!';
                        descEl.textContent = 'Bấm Tất cả hoặc Đã chọn để xem lại bộ ảnh.';
                    } else {
                        titleEl.textContent = 'Không có bức ảnh nào để hiển thị';
                        descEl.textContent = 'Vui lòng kết nối thư mục hoặc chọn bộ lọc khác.';
                    }
                }
                if (resetBtn) resetBtn.hidden = !hasAnyFilter;
                emptyEl.style.display = 'block';
                return;
            }

            document.getElementById('emptyState').style.display = 'none';
            grid.style.display = 'grid';
            grid.replaceChildren();
            const batchSize = window.innerWidth <= 600 ? 12 : 24;

            const appendPhotoBatch = (startIndex) => {
                if (renderVersion !== photoRenderVersion) return;
                const batch = document.createDocumentFragment();
                const endIndex = Math.min(startIndex + batchSize, state.displayPhotos.length);
                for (let index = startIndex; index < endIndex; index += 1) {
                    const photo = state.displayPhotos[index];
                    if (index === 0 || state.displayPhotos[index - 1]?.category !== photo.category) {
                        const categoryHeading = document.createElement('div');
                        categoryHeading.className = 'photo-category-heading';
                        categoryHeading.textContent = photo.category || 'Album ảnh';
                        batch.appendChild(categoryHeading);
                    }
                    const item = document.createElement('div');
                    item.className = 'photo-item' + (state.selectedPhotos.has(photo.id) ? ' selected' : '');
                    item.setAttribute('data-photo-id', photo.id);
                    item.addEventListener('click', () => openLightbox(index));

                    const image = document.createElement('img');
                    image.referrerPolicy = 'no-referrer';
                    image.alt = photo.name;
                    image.loading = index < 6 ? 'eager' : 'lazy';
                    image.decoding = 'async';
                    if (index < 2) image.fetchPriority = 'high';
                    if (window.PhotoSelectAPI?.bindDriveImage) {
                        window.PhotoSelectAPI.bindDriveImage(image, photo, 'thumb');
                    } else {
                        image.src = photo.thumbnail;
                    }

                    const badge = document.createElement('div');
                    badge.className = 'photo-favorite-badge';
                    badge.textContent = '♥';
                    const name = document.createElement('div');
                    name.className = 'photo-name';
                    name.textContent = photo.name;
                    const commentCount = Number(state.commentCounts[photo.id] || 0);
                    const commentBadge = document.createElement('div');
                    commentBadge.className = 'photo-comment-count';
                    commentBadge.dataset.commentCountFor = photo.id;
                    commentBadge.hidden = commentCount < 1;
                    commentBadge.textContent = `💬 ${commentCount}`;
                    const heart = document.createElement('button');
                    heart.type = 'button';
                    heart.className = 'photo-heart';
                    heart.dataset.photoId = photo.id;
                    heart.setAttribute('aria-label', state.selectedPhotos.has(photo.id) ? 'Bỏ chọn ảnh' : 'Chọn ảnh');
                    heart.setAttribute('aria-pressed', String(state.selectedPhotos.has(photo.id)));
                    heart.textContent = state.selectedPhotos.has(photo.id) ? '❤️' : '🤍';
                    heart.addEventListener('click', (event) => {
                        event.stopPropagation();
                        toggleFavorite(photo.id);
                    });
                    const overlay = document.createElement('div');
                    overlay.className = 'photo-overlay';
                    const top = document.createElement('div');
                    top.className = 'photo-top';
                    const number = document.createElement('span');
                    number.className = 'photo-number';
                    number.textContent = '#' + (photo.orderNumber || (index + 1));
                    top.appendChild(number);
                    overlay.appendChild(top);
                    if (CONFIG.IS_SHARED_ALBUM) {
                        const downloadBtn = document.createElement('button');
                        downloadBtn.type = 'button';
                        downloadBtn.className = 'photo-download-btn';
                        downloadBtn.title = 'Tải ảnh gốc chất lượng cao nhất';
                        downloadBtn.setAttribute('aria-label', `Tải ảnh gốc ${photo.name || ''}`);
                        downloadBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11m-5-5 5 5 5-5M4 15v4h16v-4"/></svg>';
                        downloadBtn.addEventListener('click', (event) => {
                            event.stopPropagation();
                            const photoNum = photo.orderNumber || (index + 1);
                            requestDownloadConfirmation({
                                title: 'Tải ảnh chất lượng gốc',
                                message: `Ảnh #${photoNum} sẽ được tải về với độ phân giải gốc từ Google Drive.`,
                                photo,
                                photoNumber: photoNum,
                                triggerButton: downloadBtn
                            });
                        });
                        item.append(image, badge, name, commentBadge, downloadBtn, heart, overlay);
                    } else {
                        item.append(image, badge, name, commentBadge, heart, overlay);
                    }
                    batch.appendChild(item);
                }
                grid.appendChild(batch);
                if (endIndex < state.displayPhotos.length) {
                    requestAnimationFrame(() => appendPhotoBatch(endIndex));
                }
            };

            appendPhotoBatch(0);
        }

        function toggleFavorite(id) {
    id = String(id);
    quickFilterRunId += 1;
    if (state.selectedPhotos.has(id)) {
        state.selectedPhotos.delete(id);
    } else {
        state.selectedPhotos.add(id);
    }
    
    // Lưu ngay trạng thái chọn vào bộ nhớ/database
    saveSharedSelections(CONFIG.DRIVE_FOLDER_ID);
    updateStats();

    const nextSelected = state.selectedPhotos.has(id);

    document.querySelectorAll('.photo-heart').forEach(heart => {
        if (String(heart.dataset.photoId) !== String(id)) return;
        heart.textContent = nextSelected ? '❤️' : '🤍';
        heart.setAttribute('aria-label', nextSelected ? 'Bỏ chọn ảnh' : 'Chọn ảnh');
        heart.setAttribute('aria-pressed', String(nextSelected));
        heart.classList.add('animate');
        setTimeout(() => heart.classList.remove('animate'), 380);
    });

    document.querySelectorAll('.photo-item').forEach(photoItem => {
        if (String(photoItem.dataset.photoId) === String(id)) {
            photoItem.classList.toggle('selected', nextSelected);
        }
    });

    const currentLightboxPhoto = state.displayPhotos[state.currentLightboxIndex];
    const lightboxHeart = document.getElementById('lightboxHeart');
    if (lightboxHeart && currentLightboxPhoto && String(currentLightboxPhoto.id) === String(id)) {
        lightboxHeart.textContent = nextSelected ? '❤️' : '🤍';
        lightboxHeart.classList.add('animate');
        setTimeout(() => lightboxHeart.classList.remove('animate'), 380);
    }
}


        async function loadSharedSelections(folderId, loadVersion = albumLoadVersion) {
            if (!folderId) return;
            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: 'load_state',
                        keys: [`photoSelectionsByAlbum:${folderId}`]
                    })
                });
                const result = await response.json();
                if (loadVersion !== albumLoadVersion || folderId !== CONFIG.DRIVE_FOLDER_ID) return;
                const selected = result.data?.[`photoSelectionsByAlbum:${folderId}`];
                const albumPhotoIds = new Set(state.photos.map(photo => String(photo.id)));
                state.selectedPhotos = new Set(
                    (Array.isArray(selected) ? selected : [])
                        .map(id => String(id))
                        .filter(id => albumPhotoIds.has(id))
                );
            } catch (error) {
                console.warn('Không thể tải lựa chọn ảnh đã lưu.', error);
            }
        }

        function getSelectedPhotosMetaPayload() {
            return state.photos
                .filter(photo => state.selectedPhotos.has(String(photo.id)))
                .map(photo => ({
                    id: String(photo.id),
                    name: photo.name || '',
                    category: photo.category || 'Album'
                }));
        }

        function getCurrentGuestName() {
            const inputVal = document.getElementById('guestNameInput')?.value.trim();
            if (inputVal) return inputVal;
            if ((window.__APP_USER__ || {}).name) return window.__APP_USER__.name;
            return localStorage.getItem('photoSelectGuestName') || 'Khách xem album';
        }

        async function saveSharedSelections(folderId) {
            if (!folderId) return;
            const shareToken = new URLSearchParams(window.location.search).get('share') || '';
            try {
                await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: 'save_photo_selection',
                        folder_id: folderId,
                        share_token: shareToken,
                        guest_name: getCurrentGuestName(),
                        selected_photos: [...state.selectedPhotos],
                        photo_meta: getSelectedPhotosMetaPayload()
                    })
                });
            } catch (error) {
                console.warn('Không thể lưu lựa chọn ảnh.', error);
            }
        }

        async function confirmGuestSelectionSubmission() {
            const folderId = CONFIG.DRIVE_FOLDER_ID || document.getElementById('folderId')?.value.trim();
            if (!folderId) return;
            const shareToken = new URLSearchParams(window.location.search).get('share') || '';
            const btn = document.getElementById('confirmGuestSelectionBtn');
            if (btn) btn.disabled = true;
            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        action: 'confirm_guest_selection',
                        folder_id: folderId,
                        share_token: shareToken,
                        guest_name: getCurrentGuestName(),
                        selected_photos: [...state.selectedPhotos],
                        photo_meta: getSelectedPhotosMetaPayload()
                    })
                });
                const result = await response.json();
                if (!response.ok || !result.success) throw new Error(result.message || 'Không thể gửi danh sách.');
                showToast(`✅ ${result.message || 'Đã gửi danh sách ảnh đã chọn cho Studio!'}`);
            } catch (error) {
                showToast(`❌ ${error.message || 'Không thể gửi danh sách ảnh.'}`);
            } finally {
                if (btn) btn.disabled = false;
            }
        }

function updateStats() {
    const visibleAlbumPhotos = state.currentCategory === 'all'
        ? state.photos
        : state.photos.filter(photo => photo.category === state.currentCategory);
    
    const total = visibleAlbumPhotos.length;
    const selected = visibleAlbumPhotos.reduce(
        (count, photo) => count + (state.selectedPhotos.has(String(photo.id)) ? 1 : 0),
        0
    );

    // Cập nhật các con số lên giao diện
    document.getElementById('statTotal').textContent = total;
    document.getElementById('statSelected').textContent = selected;
    document.getElementById('statUnselected').textContent = total - selected;
    
    // ĐỒNG BỘ HIỂN THỊ SỐ LƯỢNG VÀO NÚT LỌC ẢNH NHANH VÀ BỘ LỌC
    const allCountEl = document.getElementById('allFilterCount');
    if (allCountEl) allCountEl.textContent = total;
    document.getElementById('selectedFilterCount').textContent = selected;
    const unselCountEl = document.getElementById('unselectedFilterCount');
    if (unselCountEl) unselCountEl.textContent = Math.max(0, total - selected);
    document.getElementById('copiedCount').textContent = selected; // Thay thế số 0 mặc định thành số thực tế

    // Cập nhật số lượng bình luận theo đúng thư mục con đang xem
    const visiblePhotoIds = new Set(visibleAlbumPhotos.map(p => String(p.id)));
    let visibleCommentsCount = 0;
    if (allPhotoComments) {
        visibleCommentsCount = allPhotoComments.filter(c => visiblePhotoIds.has(String(c.photo_id))).length;
    } else {
        visibleAlbumPhotos.forEach(p => {
            visibleCommentsCount += Number(state.commentCounts[p.id] || 0);
        });
    }
    const statCommentsEl = document.getElementById('statComments');
    if (statCommentsEl) statCommentsEl.textContent = visibleCommentsCount;

    const bottomBar = document.getElementById('bottomBar');
    document.getElementById('bottomBarCount').textContent = selected;
    bottomBar.classList.toggle('show', selected > 0);
}


        function resetAllPhotoFilters() {
            state.searchQuery = '';
            state.currentFilter = 'all';
            state.currentCategory = 'all';
            const searchEl = document.getElementById('searchInput');
            if (searchEl) searchEl.value = '';
            const clearBtn = document.getElementById('clearSearchBtn');
            if (clearBtn) clearBtn.hidden = true;
            const catSel = document.getElementById('categorySelect');
            if (catSel) catSel.value = 'all';
            document.querySelectorAll('.filter-btn, .stat-item').forEach(b => b.classList.toggle('active', b.dataset.filter === 'all'));
            document.querySelectorAll('.album-category-pill').forEach(btn => {
                const isAll = btn.dataset.category === 'all';
                btn.classList.toggle('active', isAll);
                btn.setAttribute('aria-pressed', String(isAll));
            });
            applyFilters();
            updateStats();
        }

        function applyFilters() {
            let list = [...state.photos];
            if (state.searchQuery) {
                const q = state.searchQuery;
                const orderMatch = q.match(/^#?(\d+)$/);
                if (orderMatch) {
                    const normalizedNum = String(parseInt(orderMatch[1], 10));
                    const strictOrder = q.startsWith('#');
                    list = list.filter(p => {
                        const orderStr = String(p.orderNumber || '');
                        if (strictOrder) return orderStr === normalizedNum;
                        return orderStr === normalizedNum
                            || orderStr.includes(orderMatch[1])
                            || String(p.name || '').toLowerCase().includes(q);
                    });
                } else {
                    list = list.filter(p => String(p.name || '').toLowerCase().includes(q));
                }
            }
            if (state.currentCategory !== 'all') {
                list = list.filter(p => p.category === state.currentCategory);
            }
            if (state.currentFilter === 'selected') {
                list = list.filter(p => state.selectedPhotos.has(String(p.id)));
            } else if (state.currentFilter === 'unselected') {
                list = list.filter(p => !state.selectedPhotos.has(String(p.id)));
            }
            state.displayPhotos = list;
            renderPhotoGrid();
        }

        function handleSearch(e) {
            state.searchQuery = e.target.value.toLowerCase().trim();
            const clearBtn = document.getElementById('clearSearchBtn');
            if (clearBtn) clearBtn.hidden = !state.searchQuery;
            applyFilters();
        }

        function handleSort(e) {
            const val = e.target.value;
            if (val === 'name-asc') state.displayPhotos.sort((a, b) => a.name.localeCompare(b.name));
            if (val === 'name-desc') state.displayPhotos.sort((a, b) => b.name.localeCompare(a.name));
            renderPhotoGrid();
        }

        function openLightbox(index, transitionDirection = 0) {
            state.currentLightboxIndex = index;
            const photo = state.displayPhotos[index];
            if (!photo) return;
            const lightboxImage = document.getElementById('lightboxImage');
            if (transitionDirection !== 0) {
                lightboxImage.classList.remove('is-switching-next', 'is-switching-prev');
                void lightboxImage.offsetWidth;
                lightboxImage.classList.add(transitionDirection > 0 ? 'is-switching-next' : 'is-switching-prev');
                window.setTimeout(() => lightboxImage.classList.remove('is-switching-next', 'is-switching-prev'), 320);
            }
            lightboxScale = 1;
            lightboxTranslateX = 0;
            lightboxTranslateY = 0;
            lightboxImage.style.transformOrigin = 'center center';
            updateLightboxZoom();
            closeLightboxDownloadMenu();
            const dlStatusEl = document.getElementById('lightboxDownloadStatus');
            if (dlStatusEl) dlStatusEl.textContent = '';
            updateLightboxDownloadAvailability();
            const photoId = String(photo.id);
            lightboxImage.dataset.photoId = photoId;
            lightboxImage.referrerPolicy = 'no-referrer';
            lightboxImage.alt = photo.name || 'Ảnh album';
            if (window.PhotoSelectAPI?.bindDriveImage) {
                window.PhotoSelectAPI.bindDriveImage(lightboxImage, photo, 'full', () => {
                    showToast('Không thể tải ảnh xem trước');
                });
            } else {
                lightboxImage.onerror = () => {
                    lightboxImage.onerror = null;
                    showToast('Không thể tải ảnh xem trước');
                };
                lightboxImage.src = photo.thumbnail;

                const fullResolutionImage = new Image();
                fullResolutionImage.decoding = 'async';
                fullResolutionImage.fetchPriority = 'high';
                fullResolutionImage.referrerPolicy = 'no-referrer';
                fullResolutionImage.src = photo.url;
                fullResolutionImage.decode().then(() => {
                    if (lightboxImage.dataset.photoId === photoId) {
                        lightboxImage.src = photo.url;
                    }
                }).catch(() => {});
            }

            document.getElementById('lightboxPhotoNumber').textContent = `#${photo.orderNumber || (index + 1)}`;
            document.getElementById('lightboxCaption').textContent = photo.name || 'Ảnh album';
            const dlToggleBtn = document.getElementById('lightboxDownloadToggle');
            if (dlToggleBtn) {
                const sizeText = formatPhotoBytes(photo.size);
                dlToggleBtn.title = sizeText
                    ? `Tải ảnh gốc (${sizeText})`
                    : 'Tải ảnh gốc chất lượng cao nhất';
            }
            document.getElementById('lightboxCommentInput').value = '';
            document.getElementById('lightboxHeart').textContent = state.selectedPhotos.has(photo.id) ? '❤️' : '🤍';
            document.getElementById('lightbox').classList.add('active');
            preloadLightboxNeighbors(index, transitionDirection);
            loadPhotoComments(photo.id);
        }

        function closeLightboxDownloadMenu() {
            const menu = document.getElementById('lightboxDownloadMenu');
            const toggle = document.getElementById('lightboxDownloadToggle');
            menu?.classList.remove('is-open');
            toggle?.setAttribute('aria-expanded', 'false');
        }

        function updateLightboxDownloadAvailability() {
            const isAllowed = getCurrentAlbumPermission();
            const shouldHideDownloads = isGuestSharedView() && !isAllowed;
            document.body.classList.toggle('guest-save-disabled', shouldHideDownloads);
            [
                document.getElementById('toolbarZipBtn'),
                document.getElementById('lightboxDownloadWrap')
            ].forEach(control => {
                if (!control) return;
                control.hidden = shouldHideDownloads;
                control.style.display = shouldHideDownloads ? 'none' : '';
            });
            const guestDownloadActions = document.getElementById('guestDownloadActions');
            if (guestDownloadActions) {
                const showGuestDownloads = CONFIG.IS_SHARED_ALBUM && isAllowed;
                guestDownloadActions.hidden = !showGuestDownloads;
                guestDownloadActions.style.display = showGuestDownloads ? 'flex' : 'none';
            }
            const controls = [
                document.getElementById('lightboxDownloadToggle'),
                document.getElementById('guestDownloadSelectedBtn'),
                document.getElementById('guestDownloadAllBtn')
            ];
            controls.forEach(control => {
                if (!control) return;
                control.disabled = !isAllowed;
                if (control.id !== 'lightboxDownloadToggle') {
                    control.title = isAllowed ? '' : 'Chủ album chưa bật quyền lưu ảnh';
                }
            });
            if (state.photos.length && CONFIG.IS_SHARED_ALBUM) {
                updateGuestHeroMetaText(state.photos.length);
            }
            if (!isAllowed) closeLightboxDownloadMenu();
        }

        function isMobileDownloadBlocked() {
            return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
                || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        }

        function isIOSDevice() {
            return /iPad|iPhone|iPod/i.test(navigator.userAgent || '')
                || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        }

        function isAndroidDevice() {
            return /Android/i.test(navigator.userAgent || '');
        }

        function isInAppMobileBrowser() {
            const ua = navigator.userAgent || '';
            return /Zalo|FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|TikTok|BytedanceWebview|wv\)/i.test(ua);
        }

        function showMobileDownloadNotice() {
            document.getElementById('mobileDownloadNoticeModal').classList.add('active');
        }

        function formatPhotoBytes(bytes) {
            const num = Number(bytes || 0);
            if (!Number.isFinite(num) || num <= 0) return '';
            if (num >= 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB`;
            if (num >= 1024) return `${Math.round(num / 1024)} KB`;
            return `${num} B`;
        }

        const KNOWN_PHOTO_EXT_RE = /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?)$/i;

        function buildSanitizedPhotoFilename(photo, fallbackIndex = 1) {
            let name = String(photo?.name || `anh-${fallbackIndex}`)
                .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
                .trim()
                .replace(/^\.+/, '');
            if (!name) name = `anh-${fallbackIndex}`;
            // Chỉ giữ lại các đuôi ảnh hợp lệ; tên chứa dấu chấm số (vd: Anh.01, 2026.12) vẫn phải gắn .jpg
            if (!KNOWN_PHOTO_EXT_RE.test(name)) name += '.jpg';
            return name;
        }

        function getDirectGoogleDriveDownloadUrl(photo) {
            if (!photo) return '';
            if (window.PhotoSelectAPI?.getDriveOriginalDownloadUrl) {
                return window.PhotoSelectAPI.getDriveOriginalDownloadUrl(photo);
            }
            if (photo.webContentLink) return String(photo.webContentLink);
            return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(String(photo.id || ''))}`;
        }

        function getSameOriginProxyDownloadUrl(photo, filename) {
            if (!photo) return '';
            if (typeof photo.fullUrl === 'string' && photo.fullUrl.startsWith('data:')) return '';
            const rawProxy = window.PhotoSelectAPI?.getDriveProxyDownloadUrl
                ? window.PhotoSelectAPI.getDriveProxyDownloadUrl(photo, filename)
                : '';
            if (!rawProxy) return '';
            return rawProxy.includes('drive_proxy=download')
                ? `${rawProxy}${getSharedDownloadQuery()}`
                : rawProxy;
        }

        function triggerDirectProxyDownload(downloadUrl, filename) {
            const link = document.createElement('a');
            link.href = downloadUrl;
            link.download = filename;
            link.referrerPolicy = 'same-origin';
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            window.setTimeout(() => link.remove(), 4000);
        }

        function triggerBrowserBlobDownload(blob, filename) {
            const objectUrl = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = objectUrl;
            link.download = filename;
            link.rel = 'noopener';
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            window.setTimeout(() => {
                link.remove();
                URL.revokeObjectURL(objectUrl);
            }, 60000);
        }

        function buildShareableImageFile(blob, filename) {
            if (typeof File !== 'function' || !blob) return null;
            const mime = (blob.type && blob.type.startsWith('image/')) ? blob.type : 'image/jpeg';
            try {
                return new File([blob], filename, { type: mime });
            } catch {
                return null;
            }
        }

        function canShareImageFile(file) {
            if (!file || typeof navigator.share !== 'function') return false;
            try {
                return typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
            } catch {
                return false;
            }
        }

        function canShareImageFiles(files) {
            if (!Array.isArray(files) || !files.length || typeof navigator.share !== 'function') return false;
            try {
                return typeof navigator.canShare === 'function' ? navigator.canShare({ files }) : false;
            } catch {
                return false;
            }
        }

        async function readResponseBlobWithProgress(response, onProgress) {
            const total = Number(response.headers.get('content-length') || 0);
            const contentType = response.headers.get('content-type') || 'image/jpeg';
            if (!response.body || typeof response.body.getReader !== 'function') {
                onProgress?.({ loaded: 0, total, percent: null });
                return response.blob();
            }
            const reader = response.body.getReader();
            const chunks = [];
            let loaded = 0;
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value) {
                    chunks.push(value);
                    loaded += value.byteLength;
                    const percent = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : null;
                    onProgress?.({ loaded, total, percent });
                }
            }
            if (total > 0 && loaded < total) {
                throw new Error(`Ảnh bị tải thiếu dữ liệu (${formatPhotoBytes(loaded)}/${formatPhotoBytes(total)}). Vui lòng thử lại.`);
            }
            onProgress?.({ loaded, total: total || loaded, percent: 100 });
            return new Blob(chunks, { type: contentType.split(';')[0].trim() || 'image/jpeg' });
        }

        async function verifyCompleteImageBlob(blob, expectedLength = 0, filename = '') {
            if (!blob || blob.size === 0) {
                throw new Error(`Ảnh ${filename || ''} bị trống dữ liệu.`);
            }
            if (blob.type && /text\/html/i.test(blob.type)) {
                throw new Error(`Google Drive trả về trang xác nhận thay vì ảnh: ${filename || 'ảnh'}`);
            }
            if (expectedLength > 0 && blob.size < expectedLength) {
                throw new Error(`Ảnh ${filename || ''} bị ngắt giữa chừng (${blob.size}/${expectedLength} bytes).`);
            }
            // Kiểm tra JPEG EOI (FF D9) khi không có Content-Length để phát hiện ảnh bị cắt cụt (xám nửa dưới)
            const isJpeg = (blob.type && blob.type.toLowerCase().includes('jpeg')) || /\.jpe?g$/i.test(String(filename || ''));
            if (isJpeg && expectedLength === 0 && blob.size > 4096) {
                const tailBuf = await blob.slice(Math.max(0, blob.size - 8192)).arrayBuffer();
                const tail = new Uint8Array(tailBuf);
                let hasEoi = false;
                for (let i = tail.length - 2; i >= 0; i -= 1) {
                    if (tail[i] === 0xff && tail[i + 1] === 0xd9) {
                        hasEoi = true;
                        break;
                    }
                }
                if (!hasEoi) {
                    // Cho phép bỏ qua nếu là ảnh Motion Photo có đuôi MP4 ('ftyp'/'moov')
                    let hasMp4Marker = false;
                    for (let i = 0; i <= tail.length - 4; i += 1) {
                        if ((tail[i] === 0x66 && tail[i + 1] === 0x74 && tail[i + 2] === 0x79 && tail[i + 3] === 0x70)
                            || (tail[i] === 0x6d && tail[i + 1] === 0x6f && tail[i + 2] === 0x6f && tail[i + 3] === 0x76)) {
                            hasMp4Marker = true;
                            break;
                        }
                    }
                    if (!hasMp4Marker) {
                        throw new Error(`Ảnh ${filename || ''} bị cắt cụt dữ liệu giữa chừng.`);
                    }
                }
            }
            return blob;
        }

        async function fetchOriginalDrivePhotoBlob(photo, { signal, onProgress } = {}) {
            if (typeof photo?.fullUrl === 'string' && photo.fullUrl.startsWith('data:')) {
                const res = await fetch(photo.fullUrl, { signal });
                return res.blob();
            }
            const filename = buildSanitizedPhotoFilename(photo);
            const proxyUrl = getSameOriginProxyDownloadUrl(photo, filename);
            if (proxyUrl) {
                const response = await fetch(proxyUrl, {
                    cache: 'no-store',
                    credentials: 'same-origin',
                    signal
                });
                if (!response.ok) {
                    let errMsg = '';
                    try {
                        const errJson = await response.clone().json();
                        errMsg = errJson?.error?.message || '';
                    } catch {
                        errMsg = await response.text().catch(() => '');
                    }
                    const err = new Error(errMsg || `Không thể tải ảnh gốc (HTTP ${response.status}).`);
                    err.status = response.status;
                    throw err;
                }
                const contentType = response.headers.get('content-type') || '';
                if (/text\/html/i.test(contentType)) {
                    throw new Error('Google Drive trả về trang xác nhận thay vì ảnh gốc.');
                }
                const expectedLength = Number(response.headers.get('content-length') || 0);
                const blob = await readResponseBlobWithProgress(response, onProgress);
                return verifyCompleteImageBlob(blob, expectedLength, filename);
            }
            if (window.PhotoSelectAPI?.isMockMode && window.PhotoSelectAPI.isMockMode()) {
                return window.PhotoSelectAPI.driveDownloadBlob(photo.id, signal, filename);
            }
            const url = `photowedding/app.php?drive_proxy=download&file_id=${encodeURIComponent(photo.id)}&filename=${encodeURIComponent(filename)}${getSharedDownloadQuery()}`;
            const response = await fetch(url, { cache: 'no-store', signal });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            const blob = await readResponseBlobWithProgress(response, onProgress);
            if (!blob || (blob.type && /text\/html/i.test(blob.type))) {
                throw new Error('Drive returned HTML instead of image');
            }
            return blob;
        }

        async function downloadOriginalPhotoFile(photo, { statusEl = null, triggerButton = null } = {}) {
            if (!ensureAlbumAllowsSave('tải ảnh')) return;
            if (!photo) return;
            const filename = buildSanitizedPhotoFilename(photo, state.currentLightboxIndex + 1);
            const sizeLabel = formatPhotoBytes(photo.size);
            const prevHtml = triggerButton ? triggerButton.innerHTML : '';
            if (triggerButton) {
                triggerButton.disabled = true;
                if (triggerButton.classList.contains('photo-download-btn') || triggerButton.id === 'lightboxDownloadToggle') {
                    triggerButton.textContent = '⏳';
                }
            }
            if (statusEl) {
                statusEl.textContent = sizeLabel
                    ? `Đang tải ảnh gốc (${sizeLabel})...`
                    : 'Đang tải ảnh gốc chất lượng cao nhất...';
            }

            try {
                const blob = await fetchOriginalDrivePhotoBlob(photo);
                const actualSize = formatPhotoBytes(blob.size) || sizeLabel;
                const file = buildShareableImageFile(blob, filename);

                if (isIOSDevice() && !isInAppMobileBrowser() && canShareImageFile(file)) {
                    try {
                        await navigator.share({ files: [file], title: filename });
                        const okMsg = `✅ Đã lưu ảnh gốc (${actualSize || 'Full'}).`;
                        if (statusEl) statusEl.textContent = okMsg;
                        showToast(okMsg, { force: true });
                        return;
                    } catch (shareErr) {
                        if (shareErr?.name === 'AbortError') {
                            if (statusEl) statusEl.textContent = 'Đã hủy lưu ảnh.';
                            return;
                        }
                    }
                }

                triggerBrowserBlobDownload(blob, filename);
                const okMsg = `✅ Đã tải ảnh gốc (${actualSize || 'Full'}).`;
                if (statusEl) statusEl.textContent = okMsg;
                showToast(okMsg, { force: true });
            } catch (error) {
                console.warn('Tải ảnh gốc qua proxy gặp lỗi:', error);
                if (statusEl) statusEl.textContent = '❌ Không thể tải ảnh gốc. Vui lòng thử lại.';
                showToast('❌ Không thể tải ảnh gốc. Vui lòng thử lại.', { force: true });
            } finally {
                if (triggerButton) {
                    triggerButton.disabled = false;
                    triggerButton.innerHTML = prevHtml;
                }
            }
        }

        let pendingDownloadAction = null;
        let pendingDownloadSession = null;
        let downloadModalSessionSeq = 0;
        let zipDownloadSessionId = 0;
        let activeZipBlobUrl = '';

        function cleanupPendingDownloadSession() {
            if (!pendingDownloadSession) return;
            try { pendingDownloadSession.abortController?.abort(); } catch {}
            pendingDownloadSession = null;
        }

        function setDownloadConfirmVisualState({ mode = 'confirm', progressText = '', percent = null, errorText = '', readyMessage = '' } = {}) {
            const iconWrap = document.getElementById('downloadConfirmIcon');
            const msgEl = document.getElementById('downloadConfirmMessage');
            const progressBox = document.getElementById('downloadConfirmProgress');
            const progressTextEl = document.getElementById('downloadConfirmProgressText');
            const trackEl = document.getElementById('downloadConfirmTrack');
            const fillEl = document.getElementById('downloadConfirmFill');
            const errorBox = document.getElementById('downloadConfirmError');
            const errorTextEl = document.getElementById('downloadConfirmErrorText');
            const proceedBtn = document.getElementById('downloadConfirmProceedBtn');
            const proceedLabel = document.getElementById('downloadConfirmProceedLabel');

            if (iconWrap) {
                iconWrap.classList.remove('is-success', 'is-error');
                const sym = iconWrap.querySelector('.pf-symbol');
                if (mode === 'error') {
                    iconWrap.classList.add('is-error');
                    if (sym) sym.textContent = 'error';
                } else if (mode === 'tap-to-save') {
                    iconWrap.classList.add('is-success');
                    if (sym) sym.textContent = 'check_circle';
                } else if (sym) {
                    sym.textContent = pendingDownloadSession?.photo ? 'download' : 'folder_zip';
                }
            }

            if (progressBox) progressBox.hidden = mode !== 'loading';
            if (errorBox) errorBox.hidden = mode !== 'error';

            if (mode === 'loading') {
                if (progressTextEl) progressTextEl.textContent = progressText || 'Đang tải ảnh gốc...';
                if (fillEl) {
                    if (typeof percent === 'number' && Number.isFinite(percent)) {
                        fillEl.classList.remove('is-indeterminate');
                        fillEl.style.width = `${Math.max(4, Math.min(100, percent))}%`;
                        trackEl?.setAttribute('aria-valuenow', String(Math.round(percent)));
                    } else {
                        fillEl.classList.add('is-indeterminate');
                        fillEl.style.width = '';
                    }
                }
                if (proceedBtn) proceedBtn.disabled = true;
                if (proceedLabel) proceedLabel.textContent = 'Đang lưu...';
            } else if (mode === 'tap-to-save') {
                if (msgEl && readyMessage) msgEl.textContent = readyMessage;
                if (proceedBtn) proceedBtn.disabled = false;
                if (proceedLabel) proceedLabel.textContent = 'Lưu vào Thư viện ảnh';
            } else if (mode === 'error') {
                if (errorTextEl) errorTextEl.textContent = errorText || 'Không thể tải ảnh gốc. Vui lòng thử lại.';
                if (proceedBtn) proceedBtn.disabled = false;
                if (proceedLabel) proceedLabel.textContent = 'Thử lại';
            } else if (mode === 'confirm') {
                if (proceedBtn) proceedBtn.disabled = false;
                if (proceedLabel) {
                    proceedLabel.textContent = pendingDownloadSession?.confirmLabel
                        || (pendingDownloadSession?.photo ? 'Tải ảnh gốc' : 'Xác nhận tải');
                }
            }
        }

        function startSinglePhotoPrefetch(session) {
            if (!session || !session.photo) return;
            const controller = new AbortController();
            session.abortController = controller;
            session.error = null;
            session.resolvedBlob = null;
            session.promise = fetchOriginalDrivePhotoBlob(session.photo, {
                signal: controller.signal,
                onProgress: ({ loaded, total, percent }) => {
                    if (!pendingDownloadSession || pendingDownloadSession.id !== session.id) return;
                    session.lastProgress = { loaded, total, percent };
                    if (session.userConfirmed) {
                        const label = total > 0
                            ? `Đang tải ảnh gốc... ${formatPhotoBytes(loaded)} / ${formatPhotoBytes(total)} (${percent ?? 0}%)`
                            : (loaded > 0 ? `Đang tải ảnh gốc... ${formatPhotoBytes(loaded)}` : 'Đang tải ảnh gốc...');
                        setDownloadConfirmVisualState({ mode: 'loading', progressText: label, percent });
                    } else {
                        const sizeEl = document.getElementById('downloadConfirmSubmeta');
                        if (sizeEl && typeof percent === 'number' && percent > 0 && percent < 100) {
                            sizeEl.textContent = `Đang chuẩn bị ảnh gốc... ${percent}%`;
                        }
                    }
                }
            }).then(blob => {
                if (pendingDownloadSession && pendingDownloadSession.id === session.id) {
                    session.resolvedBlob = blob;
                    const sizeEl = document.getElementById('downloadConfirmSubmeta');
                    if (sizeEl && blob?.size) {
                        sizeEl.textContent = `Ảnh gốc sẵn sàng · ${formatPhotoBytes(blob.size)}`;
                    }
                }
                return blob;
            }).catch(err => {
                if (pendingDownloadSession && pendingDownloadSession.id === session.id) {
                    session.error = err;
                }
                throw err;
            });
            // Tránh unhandledrejection khi người dùng đóng modal trước khi bấm xác nhận
            session.promise.catch(() => {});
        }

        async function deliverPhotoDirectly(blob, filename, proxyUrl = '') {
            const ios = isIOSDevice();

            // 1. CHỈ dùng Web Share Files trên iPhone/iPad (Safari) để mở bảng "Lưu hình ảnh" thẳng vào app Ảnh (Photos).
            // Khi WiFi yếu làm quá trình tải kéo dài > 5 giây, iOS Safari hết hạn user-gesture và báo NotAllowedError:
            // tuyệt đối KHÔNG chuyển sang mở link /api/drive (sẽ làm nhảy trang & tải lại từ đầu), mà trả về 'needs-tap'
            // để khách chạm 1 lần trên nút "Lưu vào Thư viện ảnh" (ảnh đã sẵn trong RAM -> mở bảng lưu ngay trong 0ms).
            if (ios) {
                const file = buildShareableImageFile(blob, filename);
                if (canShareImageFile(file)) {
                    try {
                        await navigator.share({ files: [file], title: filename });
                        return 'saved';
                    } catch (err) {
                        if (err?.name === 'AbortError') return 'cancelled';
                        return 'needs-tap';
                    }
                }
                triggerBrowserBlobDownload(blob, filename);
                return 'saved';
            }

            // 2. Android & Desktop: ưu tiên tải trực tiếp qua endpoint HTTPS chuẩn (Content-Type ảnh đã kiểm định magic bytes + đuôi .jpg/.png)
            // để Android DownloadManager lưu thẳng vào Download và hiển thị ngay trong Bộ sưu tập ảnh (tránh lỗi blob -> .bin).
            if (proxyUrl) {
                triggerDirectProxyDownload(proxyUrl, filename);
                return 'saved';
            }

            triggerBrowserBlobDownload(blob, filename);
            return 'saved';
        }

        function requestDownloadConfirmation({
            title = 'Xác nhận tải ảnh',
            eyebrow = '',
            message = '',
            confirmLabel = '',
            photo = null,
            photoNumber = null,
            triggerButton = null,
            onConfirm = null
        } = {}) {
            const modal = document.getElementById('downloadConfirmModal');
            if (!modal) {
                if (photo) downloadOriginalPhotoFile(photo, { triggerButton });
                else onConfirm?.();
                return;
            }
            cleanupPendingDownloadSession();
            const sessionId = ++downloadModalSessionSeq;
            const filename = photo ? buildSanitizedPhotoFilename(photo, photoNumber || 1) : '';
            const proxyUrl = photo ? getSameOriginProxyDownloadUrl(photo, filename) : '';

            pendingDownloadAction = typeof onConfirm === 'function' ? onConfirm : null;
            pendingDownloadSession = {
                id: sessionId,
                photo,
                photoNumber,
                filename,
                proxyUrl,
                confirmLabel: confirmLabel || (photo ? 'Tải ảnh gốc' : 'Xác nhận tải'),
                triggerButton,
                userConfirmed: false,
                resolvedBlob: null,
                abortController: null,
                promise: null,
                error: null,
                lastProgress: null
            };

            const titleEl = document.getElementById('downloadConfirmTitle');
            const eyebrowEl = document.getElementById('downloadConfirmEyebrow');
            const msgEl = document.getElementById('downloadConfirmMessage');
            const previewCard = document.getElementById('downloadConfirmPreviewCard');
            const thumbEl = document.getElementById('downloadConfirmThumb');
            const numEl = document.getElementById('downloadConfirmPhotoNum');
            const nameEl = document.getElementById('downloadConfirmFilename');
            const submetaEl = document.getElementById('downloadConfirmSubmeta');

            if (titleEl) titleEl.textContent = title;
            if (eyebrowEl) eyebrowEl.textContent = eyebrow || (photo ? 'PicFlow · Ảnh gốc HD' : 'PicFlow · Đóng gói ZIP');
            if (msgEl) msgEl.textContent = message || 'Bạn có chắc chắn muốn tải ảnh chất lượng gốc về máy không?';

            if (previewCard) {
                if (photo) {
                    previewCard.hidden = false;
                    if (thumbEl) {
                        thumbEl.src = photo.thumbUrl || photo.url || '';
                        thumbEl.alt = filename;
                    }
                    if (numEl) numEl.textContent = `#${photoNumber || photo.orderNumber || 1}`;
                    if (nameEl) nameEl.textContent = filename;
                    const sizeText = formatPhotoBytes(photo.size);
                    if (submetaEl) {
                        submetaEl.textContent = sizeText
                            ? `Dung lượng gốc: ${sizeText}`
                            : 'Tải trực tiếp qua máy chủ — không cần cài app Google Drive';
                    }
                } else {
                    previewCard.hidden = true;
                }
            }

            setDownloadConfirmVisualState({ mode: 'confirm' });
            modal.classList.add('active');

            // Trên iPhone/iPad pre-fetch blob ảnh gốc ngay khi mở popup để bấm "Tải ảnh gốc" mở được ngay sheet "Lưu hình ảnh" vào Thư viện ảnh.
            // Trên Android & máy tính dùng luồng tải HTTPS trực tiếp từ /api/drive?mode=download (không cần pre-fetch tốn băng thông đôi).
            if (photo && (isIOSDevice() || !proxyUrl)) {
                startSinglePhotoPrefetch(pendingDownloadSession);
            }
        }

        function closeDownloadConfirmModal() {
            pendingDownloadAction = null;
            cleanupPendingDownloadSession();
            document.getElementById('downloadConfirmModal')?.classList.remove('active');
        }

        async function proceedConfirmedDownload() {
            const session = pendingDownloadSession;
            if (!session) {
                const action = pendingDownloadAction;
                closeDownloadConfirmModal();
                action?.();
                return;
            }

            // Trường hợp tải nhiều ảnh / album ZIP
            if (!session.photo) {
                const action = pendingDownloadAction;
                closeDownloadConfirmModal();
                action?.();
                return;
            }

            if (!ensureAlbumAllowsSave('tải ảnh')) {
                closeDownloadConfirmModal();
                return;
            }

            session.userConfirmed = true;

            // Android & Desktop: tải thẳng file ảnh gốc chuẩn từ endpoint HTTPS same-origin (/api/drive?mode=download)
            // ngay trong cú chạm để Android MediaStore nhận diện và hiển thị trực tiếp trong Bộ sưu tập ảnh (không hỏi mở app, không lỗi .bin).
            if (!isIOSDevice() && session.proxyUrl) {
                const filename = session.filename;
                const proxyUrl = session.proxyUrl;
                triggerDirectProxyDownload(proxyUrl, filename);
                closeDownloadConfirmModal();
                showToast(
                    isAndroidDevice()
                        ? `✅ Đang lưu ảnh gốc vào Bộ sưu tập (Tải xuống): ${filename}`
                        : `✅ Đang tải ảnh gốc: ${filename}`,
                    { force: true }
                );
                return;
            }

            // iPhone / iPad (hoặc ảnh local data: URL): dùng blob đã pre-fetch để mở sheet "Lưu hình ảnh" vào Thư viện ảnh
            if (!session.promise || session.error) {
                startSinglePhotoPrefetch(session);
            }

            if (session.resolvedBlob) {
                const blob = session.resolvedBlob;
                const outcome = await deliverPhotoDirectly(blob, session.filename, session.proxyUrl);
                if (outcome === 'needs-tap') {
                    const sizeLabel = formatPhotoBytes(blob.size);
                    setDownloadConfirmVisualState({
                        mode: 'tap-to-save',
                        readyMessage: `Ảnh gốc đã tải xong${sizeLabel ? ` (${sizeLabel})` : ''}. Chạm nút bên dưới để mở bảng Lưu vào Thư viện ảnh.`
                    });
                    return;
                }
                closeDownloadConfirmModal();
                if (outcome === 'cancelled') {
                    showToast('Đã hủy lưu ảnh.', { force: true });
                } else {
                    showToast(`✅ Đã lưu ảnh gốc (${formatPhotoBytes(blob.size) || 'Full'})`, { force: true });
                }
                return;
            }

            const p = session.lastProgress;
            const initText = p && p.total > 0
                ? `Đang tải ảnh gốc... ${formatPhotoBytes(p.loaded)} / ${formatPhotoBytes(p.total)} (${p.percent ?? 0}%)`
                : 'Đang tải ảnh gốc...';
            setDownloadConfirmVisualState({ mode: 'loading', progressText: initText, percent: p?.percent ?? null });

            try {
                const blob = await session.promise;
                if (!pendingDownloadSession || pendingDownloadSession.id !== session.id) return;

                const outcome = await deliverPhotoDirectly(blob, session.filename, session.proxyUrl);
                if (outcome === 'needs-tap') {
                    const sizeLabel = formatPhotoBytes(blob.size);
                    setDownloadConfirmVisualState({
                        mode: 'tap-to-save',
                        readyMessage: `Ảnh gốc đã tải xong${sizeLabel ? ` (${sizeLabel})` : ''}. Do mạng tải chậm, hãy chạm 1 lần vào nút bên dưới để lưu vào Thư viện ảnh.`
                    });
                    return;
                }
                closeDownloadConfirmModal();
                if (outcome === 'cancelled') {
                    showToast('Đã hủy lưu ảnh.', { force: true });
                } else {
                    showToast(`✅ Đã lưu ảnh gốc (${formatPhotoBytes(blob.size) || 'Full'})`, { force: true });
                }
            } catch (error) {
                if (!pendingDownloadSession || pendingDownloadSession.id !== session.id) return;
                if (error?.name === 'AbortError') return;
                console.warn('Lỗi tải ảnh gốc:', error);
                setDownloadConfirmVisualState({
                    mode: 'error',
                    errorText: error?.message || 'Không thể tải ảnh gốc. Vui lòng thử lại.'
                });
            }
        }

        let zipDownloadInProgress = false;
        let zipRunningInBackground = false;

        function minimizeZipProgressToBackground() {
            if (!zipDownloadInProgress || isMobileDownloadBlocked()) return;
            zipRunningInBackground = true;
            document.getElementById('zipProgressModal')?.classList.remove('active');
            const dock = document.getElementById('zipBackgroundDock');
            if (dock) dock.hidden = false;
            showToast('📦 Đang đóng gói ZIP chạy nền — bạn có thể tiếp tục xem ảnh.', { force: true });
        }

        function expandZipProgressFromBackground() {
            zipRunningInBackground = false;
            const dock = document.getElementById('zipBackgroundDock');
            if (dock) dock.hidden = true;
            document.getElementById('zipProgressModal')?.classList.add('active');
        }

        function handleZipModalDismiss() {
            if (zipDownloadInProgress && !isMobileDownloadBlocked()) {
                minimizeZipProgressToBackground();
                return;
            }
            closeZipProgressModal();
        }

        function closeZipProgressModal() {
            const wasRunning = zipDownloadInProgress;
            zipDownloadSessionId += 1;
            zipDownloadInProgress = false;
            zipRunningInBackground = false;
            if (activeZipBlobUrl) {
                try { URL.revokeObjectURL(activeZipBlobUrl); } catch {}
                activeZipBlobUrl = '';
            }
            const manualBtn = document.getElementById('zipProgressManualBtn');
            if (manualBtn) {
                manualBtn.hidden = true;
                manualBtn.href = '#';
            }
            const minBtn = document.getElementById('zipProgressMinimizeBtn');
            if (minBtn) minBtn.hidden = true;
            const closeBtn = document.getElementById('zipProgressCloseBtn');
            if (closeBtn) closeBtn.textContent = 'Đóng';
            const dock = document.getElementById('zipBackgroundDock');
            if (dock) dock.hidden = true;
            document.getElementById('zipProgressModal')?.classList.remove('active');
            const btn = document.getElementById('toolbarZipBtn');
            if (btn) btn.disabled = false;
            if (wasRunning) {
                showToast('Đã hủy đóng gói ZIP.', { force: true });
            }
        }

        function downloadCurrentLightboxPhoto() {
            if (!ensureAlbumAllowsSave('tải ảnh')) return;
            const photo = state.displayPhotos[state.currentLightboxIndex];
            if (!photo) return;
            const button = document.getElementById('lightboxDownloadToggle');
            const numLabel = photo.orderNumber || (state.currentLightboxIndex + 1);
            requestDownloadConfirmation({
                title: 'Tải ảnh chất lượng gốc',
                message: `Ảnh #${numLabel} sẽ được tải về với độ phân giải gốc từ Google Drive.`,
                photo,
                photoNumber: numLabel,
                triggerButton: button
            });
        }

        // =========================================================================
        // MOBILE DIRECT MULTI-PHOTO DOWNLOAD (NO ZIP)
        // - Zalo / Messenger In-App Browser: hướng dẫn mở Safari / Chrome + copy link
        // - iOS Safari: chia từng đợt 6 ảnh -> Web Share API (lưu thẳng vào app Ảnh)
        // - Android Chrome/Edge: tải tuần tự từng ảnh gốc qua /api/drive?mode=download
        // =========================================================================
        const MOBILE_IOS_BATCH_SIZE = 6;
        const MOBILE_ANDROID_STEP_DELAY_MS = 850;
        const MOBILE_FETCH_TIMEOUT_MS = 45000;
        let mobileBatchSessionId = 0;
        let mobileBatchState = {
            sessionId: 0,
            active: false,
            busy: false,
            mode: 'idle',
            photos: [],
            batches: [],
            batchIndex: 0,
            readyFiles: null,
            singleFallbackIndex: 0,
            savedCount: 0,
            failedNames: [],
            abortController: null,
            wakeLock: null
        };

        async function acquireMobileWakeLock() {
            try {
                if (navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
                    mobileBatchState.wakeLock = await navigator.wakeLock.request('screen');
                }
            } catch {}
        }

        function releaseMobileWakeLock() {
            if (!mobileBatchState.wakeLock) return;
            try { mobileBatchState.wakeLock.release(); } catch {}
            mobileBatchState.wakeLock = null;
        }

        function setMobileGuestDownloadButtonsDisabled(disabled) {
            [
                document.getElementById('guestDownloadSelectedBtn'),
                document.getElementById('guestDownloadAllBtn'),
                document.getElementById('toolbarZipBtn')
            ].forEach(btn => {
                if (btn) btn.disabled = Boolean(disabled) || !getCurrentAlbumPermission();
            });
        }

        function updateMobileBatchModalUI({
            icon = 'photo_library',
            iconState = '',
            eyebrow = 'PicFlow · Lưu ảnh gốc (Không nén ZIP)',
            title = 'Lưu ảnh gốc vào máy',
            message = '',
            pillText = '',
            showProgress = true,
            percent = 0,
            tipText = '',
            errorText = '',
            primaryLabel = '',
            primaryIcon = 'download',
            primaryDisabled = false,
            secondaryLabel = 'Hủy tải'
        } = {}) {
            const modal = document.getElementById('mobileBatchDownloadModal');
            if (!modal) return;
            const iconWrap = document.getElementById('mobileBatchIcon');
            if (iconWrap) {
                iconWrap.classList.remove('is-success', 'is-error');
                if (iconState === 'success') iconWrap.classList.add('is-success');
                if (iconState === 'error') iconWrap.classList.add('is-error');
                const sym = iconWrap.querySelector('.pf-symbol');
                if (sym) sym.textContent = icon;
            }
            const eyebrowEl = document.getElementById('mobileBatchEyebrow');
            if (eyebrowEl) eyebrowEl.textContent = eyebrow;
            const titleEl = document.getElementById('mobileBatchDownloadTitle');
            if (titleEl) titleEl.textContent = title;
            const msgEl = document.getElementById('mobileBatchMessage');
            if (msgEl) msgEl.textContent = message;

            const pillEl = document.getElementById('mobileBatchPill');
            if (pillEl) {
                pillEl.hidden = !pillText;
                if (pillText) pillEl.textContent = pillText;
            }

            const trackEl = document.getElementById('mobileBatchTrack');
            const fillEl = document.getElementById('mobileBatchFill');
            const percentEl = document.getElementById('mobileBatchPercent');
            const clamped = Math.max(0, Math.min(100, Math.round(percent || 0)));
            if (trackEl) {
                trackEl.hidden = !showProgress;
                trackEl.setAttribute('aria-valuenow', String(clamped));
            }
            if (fillEl) fillEl.style.width = `${clamped}%`;
            if (percentEl) {
                percentEl.hidden = !showProgress;
                percentEl.textContent = `${clamped}%`;
            }

            const tipBox = document.getElementById('mobileBatchTip');
            const tipTextEl = document.getElementById('mobileBatchTipText');
            if (tipBox && tipTextEl) {
                tipBox.hidden = !tipText;
                tipTextEl.textContent = tipText || '';
            }

            const errBox = document.getElementById('mobileBatchError');
            const errTextEl = document.getElementById('mobileBatchErrorText');
            if (errBox && errTextEl) {
                errBox.hidden = !errorText;
                errTextEl.textContent = errorText || '';
            }

            const primaryBtn = document.getElementById('mobileBatchPrimaryBtn');
            const primaryIconEl = document.getElementById('mobileBatchPrimaryIcon');
            const primaryLabelEl = document.getElementById('mobileBatchPrimaryLabel');
            const secondaryBtn = document.getElementById('mobileBatchSecondaryBtn');
            const actionsWrap = document.getElementById('mobileBatchActions');

            if (primaryBtn) {
                primaryBtn.hidden = !primaryLabel;
                primaryBtn.disabled = Boolean(primaryDisabled);
                if (primaryIconEl) primaryIconEl.textContent = primaryIcon;
                if (primaryLabelEl) primaryLabelEl.textContent = primaryLabel;
            }
            if (secondaryBtn) {
                secondaryBtn.textContent = secondaryLabel;
            }
            if (actionsWrap) {
                actionsWrap.classList.toggle('pf-dl-actions-single', !primaryLabel);
            }

            modal.classList.add('active');
        }

        function closeMobileBatchDownloadModal() {
            const wasBusy = mobileBatchState.busy;
            mobileBatchSessionId += 1;
            try { mobileBatchState.abortController?.abort(); } catch {}
            releaseMobileWakeLock();
            mobileBatchState = {
                sessionId: mobileBatchSessionId,
                active: false,
                busy: false,
                mode: 'idle',
                photos: [],
                batches: [],
                batchIndex: 0,
                readyFiles: null,
                singleFallbackIndex: 0,
                savedCount: 0,
                failedNames: [],
                abortController: null,
                wakeLock: null
            };
            document.getElementById('mobileBatchDownloadModal')?.classList.remove('active');
            setMobileGuestDownloadButtonsDisabled(false);
            if (wasBusy) {
                showToast('Đã dừng quá trình lưu ảnh.', { force: true });
            }
        }

        async function copyCurrentAlbumUrlForMobileBrowser() {
            const url = window.location.href;
            try {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(url);
                } else {
                    const ta = document.createElement('textarea');
                    ta.value = url;
                    ta.style.position = 'fixed';
                    ta.style.opacity = '0';
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    ta.remove();
                }
                showToast('✅ Đã sao chép link! Hãy dán vào Safari hoặc Chrome để tải ảnh.', { force: true });
            } catch {
                showToast('Hãy bấm dấu ⋯ ở góc trên → chọn Mở bằng Safari / Chrome.', { force: true });
            }
        }

        async function fetchPhotoBlobWithTimeoutAndRetry(photo, sessionId, parentSignal, fallbackIndex = 1) {
            for (let attempt = 0; attempt < 3; attempt += 1) {
                if (sessionId !== mobileBatchSessionId || parentSignal?.aborted) return null;
                const reqController = new AbortController();
                const onParentAbort = () => reqController.abort();
                parentSignal?.addEventListener('abort', onParentAbort, { once: true });
                const timeoutId = window.setTimeout(() => reqController.abort(), MOBILE_FETCH_TIMEOUT_MS);
                try {
                    const blob = await fetchOriginalDrivePhotoBlob(photo, { signal: reqController.signal });
                    window.clearTimeout(timeoutId);
                    parentSignal?.removeEventListener('abort', onParentAbort);
                    return blob;
                } catch (err) {
                    window.clearTimeout(timeoutId);
                    parentSignal?.removeEventListener('abort', onParentAbort);
                    if (sessionId !== mobileBatchSessionId || parentSignal?.aborted) return null;
                    const status = Number(err?.status || 0);
                    const nonRetryable = status === 404 || status === 403 || status === 401;
                    if (nonRetryable || attempt === 2) throw err;
                    await new Promise(resolve => window.setTimeout(resolve, 450 * (2 ** attempt)));
                }
            }
            throw new Error(`Không thể tải ${buildSanitizedPhotoFilename(photo, fallbackIndex)}`);
        }

        function makeUniqueMobileFilename(photo, index, usedNames) {
            const base = buildSanitizedPhotoFilename(photo, index + 1);
            const dotIdx = base.lastIndexOf('.');
            const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
            const ext = dotIdx > 0 ? base.slice(dotIdx) : '.jpg';
            let candidate = base;
            let suffix = 1;
            while (usedNames.has(candidate.toLowerCase())) {
                candidate = `${stem}_${suffix}${ext}`;
                suffix += 1;
            }
            usedNames.add(candidate.toLowerCase());
            return candidate;
        }

        function finishMobileBatchSuccess() {
            const total = mobileBatchState.photos.length;
            const saved = mobileBatchState.savedCount;
            const failed = mobileBatchState.failedNames;
            mobileBatchState.busy = false;
            mobileBatchState.mode = 'done';
            mobileBatchState.readyFiles = null;
            releaseMobileWakeLock();
            setMobileGuestDownloadButtonsDisabled(false);

            const isAndroid = !isIOSDevice();
            const failedNote = failed.length
                ? `Có ${failed.length} ảnh không tải được do lỗi mạng (${failed.slice(0, 3).join(', ')}${failed.length > 3 ? '...' : ''}).`
                : '';

            updateMobileBatchModalUI({
                icon: 'check_circle',
                iconState: 'success',
                title: isAndroid ? `Đã gửi lệnh tải ${saved}/${total} ảnh` : `Đã lưu xong ${saved}/${total} ảnh gốc`,
                message: isAndroid
                    ? 'Toàn bộ ảnh .jpg chất lượng gốc đã được gửi về trình tải của máy và sẽ hiển thị trực tiếp trong Bộ sưu tập ảnh (Tải xuống).'
                    : 'Toàn bộ ảnh chất lượng gốc đã được lưu thẳng vào Thư viện ảnh (Photos) mà không cần giải nén ZIP.',
                showProgress: true,
                percent: 100,
                tipText: isAndroid
                    ? 'Nếu trình duyệt lúc nãy chặn tải nhiều tệp, hãy cấp quyền "Tải xuống nhiều tệp" rồi bấm Tải lại từ đầu.'
                    : '',
                errorText: failedNote,
                primaryLabel: isAndroid ? 'Tải lại từ đầu' : '',
                primaryIcon: 'refresh',
                secondaryLabel: 'Đóng'
            });
            showToast(`✅ Hoàn tất lưu ${saved}/${total} ảnh gốc!`, { force: true });
        }

        async function loadIOSMobileBatch(batchIdx) {
            const sessionId = mobileBatchState.sessionId;
            const batches = mobileBatchState.batches;
            if (sessionId !== mobileBatchSessionId) return;
            if (batchIdx >= batches.length) {
                finishMobileBatchSuccess();
                return;
            }

            const batchPhotos = batches[batchIdx];
            const totalBatches = batches.length;
            mobileBatchState.batchIndex = batchIdx;
            mobileBatchState.readyFiles = null;
            mobileBatchState.singleFallbackIndex = 0;
            mobileBatchState.busy = true;
            mobileBatchState.mode = 'ios-loading';
            try { mobileBatchState.abortController?.abort(); } catch {}
            const controller = new AbortController();
            mobileBatchState.abortController = controller;

            const pillText = totalBatches > 1
                ? `Đợt ${batchIdx + 1} / ${totalBatches} · ${batchPhotos.length} ảnh`
                : `${batchPhotos.length} ảnh gốc`;

            updateMobileBatchModalUI({
                icon: 'photo_library',
                title: `Đang tải ảnh đợt ${batchIdx + 1}/${totalBatches}`,
                message: `Đang tải 0/${batchPhotos.length} ảnh gốc từ Google Drive (không nén ZIP)...`,
                pillText,
                showProgress: true,
                percent: 4,
                tipText: 'Giữ màn hình sáng trong giây lát. Tải xong đợt này bạn chỉ cần chạm 1 nút để lưu thẳng vào app Ảnh.',
                primaryLabel: '',
                secondaryLabel: 'Hủy tải'
            });

            const results = new Array(batchPhotos.length);
            const usedNames = new Set();
            let completed = 0;
            let nextIdx = 0;
            const concurrency = Math.min(2, batchPhotos.length);

            const workers = Array.from({ length: concurrency }, async () => {
                while (true) {
                    if (sessionId !== mobileBatchSessionId || controller.signal.aborted) return;
                    const localIdx = nextIdx++;
                    if (localIdx >= batchPhotos.length) return;
                    const photo = batchPhotos[localIdx];
                    const globalIdx = batchIdx * MOBILE_IOS_BATCH_SIZE + localIdx;
                    const filename = makeUniqueMobileFilename(photo, globalIdx, usedNames);
                    try {
                        const blob = await fetchPhotoBlobWithTimeoutAndRetry(photo, sessionId, controller.signal, globalIdx + 1);
                        if (sessionId !== mobileBatchSessionId || controller.signal.aborted) return;
                        if (blob) {
                            const file = buildShareableImageFile(blob, filename);
                            results[localIdx] = { file, blob, filename };
                        }
                    } catch {
                        mobileBatchState.failedNames.push(filename);
                    } finally {
                        completed += 1;
                        if (sessionId === mobileBatchSessionId && !controller.signal.aborted) {
                            const pct = Math.max(8, Math.round((completed / batchPhotos.length) * 100));
                            updateMobileBatchModalUI({
                                icon: 'photo_library',
                                title: `Đang tải ảnh đợt ${batchIdx + 1}/${totalBatches}`,
                                message: `Đã tải ${completed}/${batchPhotos.length} ảnh gốc (Đợt ${batchIdx + 1}/${totalBatches})...`,
                                pillText,
                                showProgress: true,
                                percent: pct,
                                tipText: 'Giữ màn hình sáng trong giây lát. Tải xong đợt này bạn chỉ cần chạm 1 nút để lưu thẳng vào app Ảnh.',
                                primaryLabel: '',
                                secondaryLabel: 'Hủy tải'
                            });
                        }
                    }
                }
            });

            await Promise.all(workers);
            if (sessionId !== mobileBatchSessionId || controller.signal.aborted) return;

            const readyItems = results.filter(Boolean);
            mobileBatchState.busy = false;

            if (!readyItems.length) {
                mobileBatchState.mode = 'error';
                updateMobileBatchModalUI({
                    icon: 'error',
                    iconState: 'error',
                    title: `Không thể tải đợt ${batchIdx + 1}/${totalBatches}`,
                    message: 'Kết nối mạng không ổn định nên chưa tải được ảnh trong đợt này.',
                    pillText,
                    showProgress: false,
                    errorText: 'Kiểm tra lại kết nối Wi-Fi / 4G rồi bấm Thử tải lại đợt này.',
                    primaryLabel: 'Thử tải lại đợt này',
                    primaryIcon: 'refresh',
                    secondaryLabel: batchIdx + 1 < totalBatches ? 'Bỏ qua sang đợt sau' : 'Đóng'
                });
                return;
            }

            const shareFiles = readyItems.map(item => item.file).filter(Boolean);
            if (shareFiles.length && canShareImageFiles(shareFiles)) {
                // Giải phóng tham chiếu blob thừa, chỉ giữ đúng mảng File[] để mở bảng Lưu ảnh trong 0ms
                mobileBatchState.readyFiles = shareFiles;
                mobileBatchState.mode = 'ios-ready';
                const totalBytes = shareFiles.reduce((sum, f) => sum + (f.size || 0), 0);
                updateMobileBatchModalUI({
                    icon: 'check_circle',
                    iconState: 'success',
                    title: `Sẵn sàng lưu đợt ${batchIdx + 1}/${totalBatches}`,
                    message: `Đã tải xong ${shareFiles.length} ảnh gốc${totalBytes ? ` (${formatPhotoBytes(totalBytes)})` : ''}. Chạm nút bên dưới rồi chọn "Lưu ${shareFiles.length} hình ảnh" để lưu thẳng vào app Ảnh.`,
                    pillText,
                    showProgress: true,
                    percent: 100,
                    tipText: 'Ảnh được lưu trực tiếp vào Thư viện ảnh (Photos), không cần giải nén ZIP.',
                    primaryLabel: `Lưu ${shareFiles.length} ảnh vào Thư viện ảnh`,
                    primaryIcon: 'ios_share',
                    secondaryLabel: 'Hủy'
                });
            } else {
                // Fallback cho iOS/trình duyệt cũ không hỗ trợ share nhiều file cùng lúc: lưu từng ảnh trong đợt
                mobileBatchState.readyFiles = readyItems;
                mobileBatchState.singleFallbackIndex = 0;
                mobileBatchState.mode = 'ios-single-fallback';
                updateMobileBatchModalUI({
                    icon: 'check_circle',
                    iconState: 'success',
                    title: `Sẵn sàng lưu ${readyItems.length} ảnh`,
                    message: 'Trình duyệt này chỉ hỗ trợ lưu từng tấm một. Chạm nút bên dưới để lưu lần lượt từng ảnh gốc (không cần giải nén ZIP).',
                    pillText,
                    showProgress: true,
                    percent: 100,
                    primaryLabel: `Lưu ảnh 1/${readyItems.length} (${readyItems[0].filename})`,
                    primaryIcon: 'download',
                    secondaryLabel: 'Đóng'
                });
            }
        }

        async function runAndroidSequentialDownload(photos) {
            const sessionId = mobileBatchState.sessionId;
            mobileBatchState.busy = true;
            mobileBatchState.mode = 'android-running';
            const usedNames = new Set();

            updateMobileBatchModalUI({
                icon: 'download',
                title: `Đang tải ${photos.length} ảnh gốc`,
                message: `Đang bắt đầu gửi lệnh tải 0/${photos.length} ảnh (không nén ZIP)...`,
                pillText: `${photos.length} ảnh .jpg gốc`,
                showProgress: true,
                percent: 2,
                tipText: 'Nếu Chrome hỏi "Cho phép tải xuống nhiều tệp", hãy bấm Cho phép. Toàn bộ ảnh sẽ lưu thẳng vào Bộ sưu tập ảnh.',
                primaryLabel: '',
                secondaryLabel: 'Hủy tải'
            });

            for (let i = 0; i < photos.length; i += 1) {
                if (sessionId !== mobileBatchSessionId) return;
                const photo = photos[i];
                const filename = makeUniqueMobileFilename(photo, i, usedNames);
                const proxyUrl = getSameOriginProxyDownloadUrl(photo, filename);
                try {
                    if (proxyUrl) {
                        triggerDirectProxyDownload(proxyUrl, filename);
                    } else {
                        const blob = await fetchPhotoBlobWithTimeoutAndRetry(photo, sessionId, mobileBatchState.abortController?.signal, i + 1);
                        if (sessionId !== mobileBatchSessionId) return;
                        if (blob) triggerBrowserBlobDownload(blob, filename);
                    }
                    mobileBatchState.savedCount += 1;
                } catch {
                    mobileBatchState.failedNames.push(filename);
                }

                if (sessionId !== mobileBatchSessionId) return;
                const pct = Math.round(((i + 1) / photos.length) * 100);
                updateMobileBatchModalUI({
                    icon: 'download',
                    title: `Đang tải ${photos.length} ảnh gốc`,
                    message: `Đã gửi lệnh tải ${i + 1}/${photos.length} ảnh gốc: ${filename}`,
                    pillText: `${i + 1} / ${photos.length} ảnh`,
                    showProgress: true,
                    percent: pct,
                    tipText: 'Nếu Chrome hỏi "Cho phép tải xuống nhiều tệp", hãy bấm Cho phép. Ảnh sẽ xuất hiện trực tiếp trong Bộ sưu tập ảnh.',
                    primaryLabel: '',
                    secondaryLabel: 'Hủy tải'
                });

                if (i < photos.length - 1) {
                    await new Promise(resolve => window.setTimeout(resolve, MOBILE_ANDROID_STEP_DELAY_MS));
                }
            }

            if (sessionId !== mobileBatchSessionId) return;
            finishMobileBatchSuccess();
        }

        async function startMobileDirectBatchDownload(photos, { bypassInAppWarning = false } = {}) {
            if (!Array.isArray(photos) || !photos.length) return;
            if (!ensureAlbumAllowsSave('tải ảnh')) return;
            if (photos.length === 1) {
                await downloadOriginalPhotoFile(photos[0]);
                return;
            }

            const sessionId = ++mobileBatchSessionId;
            try { mobileBatchState.abortController?.abort(); } catch {}
            releaseMobileWakeLock();

            const batches = [];
            for (let i = 0; i < photos.length; i += MOBILE_IOS_BATCH_SIZE) {
                batches.push(photos.slice(i, i + MOBILE_IOS_BATCH_SIZE));
            }

            mobileBatchState = {
                sessionId,
                active: true,
                busy: false,
                mode: 'idle',
                photos: [...photos],
                batches,
                batchIndex: 0,
                readyFiles: null,
                singleFallbackIndex: 0,
                savedCount: 0,
                failedNames: [],
                abortController: new AbortController(),
                wakeLock: null
            };
            setMobileGuestDownloadButtonsDisabled(true);

            // 1. Trình duyệt nhúng Zalo / Messenger / Facebook thường chặn lưu nhiều ảnh cùng lúc
            if (isInAppMobileBrowser() && !bypassInAppWarning) {
                mobileBatchState.mode = 'inapp';
                setMobileGuestDownloadButtonsDisabled(false);
                updateMobileBatchModalUI({
                    icon: 'open_in_browser',
                    title: 'Mở bằng Safari / Chrome để lưu nhanh',
                    message: `Bạn đang mở link trong Zalo/Messenger nên không thể lưu ${photos.length} ảnh cùng lúc vào Thư viện ảnh.`,
                    pillText: `${photos.length} ảnh đã chọn`,
                    showProgress: false,
                    tipText: 'Cách làm (5 giây): Bấm "Sao chép link album" bên dưới rồi dán vào Safari (iPhone) hoặc Chrome (Android), hoặc bấm dấu ⋯ ở góc trên → Mở bằng trình duyệt.',
                    primaryLabel: 'Sao chép link album',
                    primaryIcon: 'content_copy',
                    secondaryLabel: 'Vẫn thử tải tại đây'
                });
                return;
            }

            await acquireMobileWakeLock();
            if (sessionId !== mobileBatchSessionId) return;

            if (isIOSDevice()) {
                await loadIOSMobileBatch(0);
            } else {
                await runAndroidSequentialDownload(photos);
            }
        }

        async function handleMobileBatchPrimaryAction() {
            const st = mobileBatchState;
            if (!st.active) return;

            if (st.mode === 'inapp') {
                await copyCurrentAlbumUrlForMobileBrowser();
                return;
            }

            if (st.mode === 'done' && !isIOSDevice()) {
                await startMobileDirectBatchDownload(st.photos, { bypassInAppWarning: true });
                return;
            }

            if (st.mode === 'error') {
                await loadIOSMobileBatch(st.batchIndex);
                return;
            }

            if (st.mode === 'ios-ready' && Array.isArray(st.readyFiles) && st.readyFiles.length) {
                const files = st.readyFiles;
                const batchNum = st.batchIndex + 1;
                const totalBatches = st.batches.length;
                const pillText = totalBatches > 1 ? `Đợt ${batchNum} / ${totalBatches} · ${files.length} ảnh` : `${files.length} ảnh gốc`;
                try {
                    await navigator.share({
                        files,
                        title: `Lưu ${files.length} ảnh gốc`
                    });
                    // Giải phóng RAM đợt vừa lưu xong rồi tự tải đợt kế tiếp
                    st.savedCount += files.length;
                    st.readyFiles = null;
                    if (st.batchIndex + 1 < totalBatches) {
                        showToast(`✅ Đã lưu đợt ${batchNum}/${totalBatches}. Đang tải tiếp đợt sau...`, { force: true });
                        await loadIOSMobileBatch(st.batchIndex + 1);
                    } else {
                        finishMobileBatchSuccess();
                    }
                } catch (err) {
                    if (st.sessionId !== mobileBatchSessionId) return;
                    if (err?.name === 'AbortError') {
                        updateMobileBatchModalUI({
                            icon: 'photo_library',
                            title: `Chưa lưu đợt ${batchNum}/${totalBatches}`,
                            message: `Bạn vừa đóng bảng Chia sẻ. Chạm nút bên dưới để mở lại bảng "Lưu ${files.length} hình ảnh" (không cần tải lại từ đầu).`,
                            pillText,
                            showProgress: true,
                            percent: 100,
                            primaryLabel: `Mở lại bảng Lưu ${files.length} ảnh`,
                            primaryIcon: 'ios_share',
                            secondaryLabel: st.batchIndex + 1 < totalBatches ? 'Bỏ qua sang đợt sau' : 'Đóng'
                        });
                    } else {
                        updateMobileBatchModalUI({
                            icon: 'error',
                            iconState: 'error',
                            title: 'Chạm lại để lưu vào Thư viện ảnh',
                            message: 'Trình duyệt cần một lần chạm trực tiếp để mở bảng Lưu hình ảnh.',
                            pillText,
                            showProgress: true,
                            percent: 100,
                            primaryLabel: `Lưu ${files.length} ảnh vào Thư viện ảnh`,
                            primaryIcon: 'ios_share',
                            secondaryLabel: 'Đóng'
                        });
                    }
                }
                return;
            }

            if (st.mode === 'ios-single-fallback' && Array.isArray(st.readyFiles) && st.readyFiles.length) {
                const items = st.readyFiles;
                const idx = st.singleFallbackIndex;
                const current = items[idx];
                if (!current) {
                    st.readyFiles = null;
                    await loadIOSMobileBatch(st.batchIndex + 1);
                    return;
                }
                if (current.file && canShareImageFile(current.file)) {
                    try {
                        await navigator.share({ files: [current.file], title: current.filename });
                    } catch (err) {
                        if (err?.name === 'AbortError') return;
                        triggerBrowserBlobDownload(current.blob, current.filename);
                    }
                } else {
                    triggerBrowserBlobDownload(current.blob, current.filename);
                }
                st.savedCount += 1;
                items[idx] = null;
                st.singleFallbackIndex += 1;
                if (st.singleFallbackIndex >= items.length) {
                    st.readyFiles = null;
                    await loadIOSMobileBatch(st.batchIndex + 1);
                } else {
                    const nextItem = items[st.singleFallbackIndex];
                    updateMobileBatchModalUI({
                        icon: 'check_circle',
                        iconState: 'success',
                        title: `Đang lưu từng ảnh (${st.singleFallbackIndex}/${items.length})`,
                        message: 'Chạm nút bên dưới để lưu tiếp tấm ảnh gốc tiếp theo.',
                        pillText: `Đợt ${st.batchIndex + 1} / ${st.batches.length}`,
                        showProgress: true,
                        percent: Math.round((st.singleFallbackIndex / items.length) * 100),
                        primaryLabel: `Lưu ảnh ${st.singleFallbackIndex + 1}/${items.length} (${nextItem.filename})`,
                        primaryIcon: 'download',
                        secondaryLabel: 'Đóng'
                    });
                }
            }
        }

        async function handleMobileBatchSecondaryAction() {
            const st = mobileBatchState;
            if (!st.active) {
                closeMobileBatchDownloadModal();
                return;
            }
            if (st.mode === 'inapp') {
                await startMobileDirectBatchDownload(st.photos, { bypassInAppWarning: true });
                return;
            }
            if ((st.mode === 'ios-ready' || st.mode === 'error') && st.batchIndex + 1 < st.batches.length) {
                const label = document.getElementById('mobileBatchSecondaryBtn')?.textContent || '';
                if (label.includes('Bỏ qua')) {
                    st.readyFiles = null;
                    await loadIOSMobileBatch(st.batchIndex + 1);
                    return;
                }
            }
            closeMobileBatchDownloadModal();
        }

        async function executeGuestSelectedDownload(selected) {
            if (selected.length === 1) {
                const btn = document.getElementById('guestDownloadSelectedBtn');
                await downloadOriginalPhotoFile(selected[0], { triggerButton: btn });
                return;
            }
            if (isMobileDownloadBlocked()) {
                await startMobileDirectBatchDownload(selected);
                return;
            }
            await downloadSelectedPhotosAsZip(selected);
        }

        async function downloadGuestSelectedPhotos() {
            if (!ensureAlbumAllowsSave('tải ảnh')) return;
            const selected = state.photos.filter(photo => state.selectedPhotos.has(String(photo.id)));
            if (!selected.length) {
                showToast('⚠️ Bạn chưa thả tim ❤️ ảnh nào. Hãy chọn ảnh hoặc bấm "Tải toàn bộ album".', { force: true });
                return;
            }
            if (selected.length === 1) {
                const onlyPhoto = selected[0];
                const numLabel = onlyPhoto.orderNumber || 1;
                requestDownloadConfirmation({
                    title: 'Tải ảnh đã chọn',
                    message: `Ảnh #${numLabel} sẽ được tải về với độ phân giải gốc từ Google Drive.`,
                    photo: onlyPhoto,
                    photoNumber: numLabel,
                    triggerButton: document.getElementById('guestDownloadSelectedBtn')
                });
                return;
            }
            if (isMobileDownloadBlocked()) {
                const ios = isIOSDevice();
                const batchCount = Math.ceil(selected.length / MOBILE_IOS_BATCH_SIZE);
                const mobileMessage = ios
                    ? `Hệ thống sẽ tải ${selected.length} ảnh gốc theo ${batchCount > 1 ? `${batchCount} đợt (${MOBILE_IOS_BATCH_SIZE} ảnh/đợt)` : '1 đợt'} để bạn lưu thẳng vào Thư viện ảnh (Photos), không cần giải nén file ZIP.`
                    : `Hệ thống sẽ tải trực tiếp từng ảnh .jpg gốc (${selected.length} ảnh) vào Bộ sưu tập ảnh trên điện thoại, không cần giải nén file ZIP.`;
                requestDownloadConfirmation({
                    title: `Lưu ${selected.length} ảnh đã chọn`,
                    eyebrow: 'PicFlow · Lưu ảnh gốc (Không nén ZIP)',
                    confirmLabel: 'Lưu ảnh vào điện thoại',
                    message: mobileMessage,
                    onConfirm: () => executeGuestSelectedDownload(selected)
                });
                return;
            }
            requestDownloadConfirmation({
                title: `Tải ${selected.length} ảnh đã chọn`,
                eyebrow: 'PicFlow · Đóng gói ZIP',
                confirmLabel: 'Đóng gói & Tải ZIP',
                message: `Hệ thống sẽ đóng gói ${selected.length} ảnh gốc bạn đã thả tim thành một file ZIP.`,
                onConfirm: () => executeGuestSelectedDownload(selected)
            });
        }

        function sanitizeZipEntrySegment(value, fallback = 'anh') {
            const normalized = String(value || '')
                .normalize('NFKD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
                .replace(/\s+/g, '_')
                .replace(/_+/g, '_')
                .replace(/^_+|_+$/g, '')
                .replace(/[. ]+$/g, '');
            return normalized || fallback;
        }

        function getAlbumSubfolderPaths(photos) {
            const paths = new Map();
            photos.forEach(photo => {
                const folderPath = Array.isArray(photo.folderPath) ? photo.folderPath : [];
                folderPath.forEach((folderName, index) => {
                    const path = folderPath.slice(0, index + 1);
                    paths.set(JSON.stringify(path), path);
                });
            });
            return [...paths.values()].sort((first, second) => first.join(' / ').localeCompare(second.join(' / '), 'vi'));
        }

        function showAlbumFolderDownloadChooser(folderPaths) {
            const list = document.getElementById('albumFolderList');
            list.replaceChildren();
            folderPaths.forEach(folderPath => {
                const label = document.createElement('label');
                label.className = 'album-folder-option';
                label.style.paddingInlineStart = `${(folderPath.length - 1) * 18}px`;

                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.checked = true;
                checkbox.value = JSON.stringify(folderPath);

                const name = document.createElement('span');
                name.textContent = folderPath.join(' / ');
                label.append(checkbox, name);
                list.appendChild(label);
            });

            const selectAll = document.getElementById('albumFolderSelectAll');
            selectAll.checked = true;
            selectAll.indeterminate = false;
            document.getElementById('albumFolderSelectionStatus').textContent =
                'Ảnh ở thư mục album sẽ được lưu trực tiếp cùng các thư mục con đã chọn.';
            document.getElementById('albumFolderDownloadModal').classList.add('active');
        }

        function syncAlbumFolderSelectAll() {
            const checkboxes = [...document.querySelectorAll('#albumFolderList input[type="checkbox"]')];
            const checkedCount = checkboxes.filter(checkbox => checkbox.checked).length;
            const selectAll = document.getElementById('albumFolderSelectAll');
            selectAll.checked = checkedCount === checkboxes.length;
            selectAll.indeterminate = checkedCount > 0 && checkedCount < checkboxes.length;
        }

        function closeAlbumFolderDownloadChooser() {
            document.getElementById('albumFolderDownloadModal').classList.remove('active');
        }

        async function startAlbumFolderDownload() {
            if (!ensureAlbumAllowsSave('tải ảnh')) return;
            const selectedPaths = [...document.querySelectorAll('#albumFolderList input[type="checkbox"]:checked')]
                .map(checkbox => JSON.parse(checkbox.value));
            const photos = state.photos.filter(photo => {
                const folderPath = Array.isArray(photo.folderPath) ? photo.folderPath : [];
                return folderPath.length === 0 || selectedPaths.some(selectedPath => (
                    selectedPath.length <= folderPath.length
                    && selectedPath.every((segment, index) => segment === folderPath[index])
                ));
            });

            if (!photos.length) {
                document.getElementById('albumFolderSelectionStatus').textContent = 'Chưa chọn thư mục nào có ảnh để tải.';
                return;
            }

            closeAlbumFolderDownloadChooser();
            if (photos.length === 1) {
                await downloadOriginalPhotoFile(photos[0]);
                return;
            }
            if (isMobileDownloadBlocked()) {
                await startMobileDirectBatchDownload(photos);
                return;
            }
            document.getElementById('zipProgressModal').classList.add('active');
            await downloadSelectedPhotosAsZip(photos);
        }

        async function downloadSharedAlbum() {
            if (!ensureAlbumAllowsSave('tải ảnh')) return;
            if (!state.photos.length) return;
            closeLightboxDownloadMenu();
            if (state.photos.length === 1) {
                const onlyPhoto = state.photos[0];
                const numLabel = onlyPhoto.orderNumber || 1;
                requestDownloadConfirmation({
                    title: 'Tải ảnh chất lượng gốc',
                    message: `Ảnh #${numLabel} sẽ được tải về với độ phân giải gốc từ Google Drive.`,
                    photo: onlyPhoto,
                    photoNumber: numLabel
                });
                return;
            }
            const folderPaths = getAlbumSubfolderPaths(state.photos);
            if (folderPaths.length) {
                showAlbumFolderDownloadChooser(folderPaths);
                return;
            }
            if (isMobileDownloadBlocked()) {
                const ios = isIOSDevice();
                const batchCount = Math.ceil(state.photos.length / MOBILE_IOS_BATCH_SIZE);
                const mobileMessage = ios
                    ? `Hệ thống sẽ tải toàn bộ ${state.photos.length} ảnh gốc theo ${batchCount > 1 ? `${batchCount} đợt (${MOBILE_IOS_BATCH_SIZE} ảnh/đợt)` : '1 đợt'} để bạn lưu thẳng vào Thư viện ảnh (Photos), không cần giải nén ZIP.`
                    : `Hệ thống sẽ tải trực tiếp từng ảnh .jpg gốc (${state.photos.length} ảnh) vào Bộ sưu tập ảnh trên điện thoại, không cần giải nén ZIP.`;
                requestDownloadConfirmation({
                    title: `Lưu toàn bộ ${state.photos.length} ảnh`,
                    eyebrow: 'PicFlow · Lưu ảnh gốc (Không nén ZIP)',
                    confirmLabel: 'Lưu ảnh vào điện thoại',
                    message: mobileMessage,
                    onConfirm: () => startMobileDirectBatchDownload(state.photos)
                });
                return;
            }
            requestDownloadConfirmation({
                title: `Tải toàn bộ ${state.photos.length} ảnh`,
                eyebrow: 'PicFlow · Đóng gói ZIP',
                confirmLabel: 'Đóng gói & Tải ZIP',
                message: `Hệ thống sẽ đóng gói toàn bộ ${state.photos.length} ảnh gốc trong album này thành một file ZIP.`,
                onConfirm: () => {
                    document.getElementById('zipProgressModal').classList.add('active');
                    downloadSelectedPhotosAsZip(state.photos);
                }
            });
        }

        function preloadLightboxNeighbors(index, direction = 1) {
            const offsets = direction < 0 ? [-1, -2] : [1, 2];
            offsets.forEach(offset => {
                const photo = state.displayPhotos[index + offset];
                if (!photo || photo.preloaded) return;
                const image = new Image();
                image.decoding = 'async';
                image.fetchPriority = 'low';
                image.src = photo.url;
                photo.preloaded = true;
            });
        }

        function getTouchDistance(touches) {
            const x = touches[0].clientX - touches[1].clientX;
            const y = touches[0].clientY - touches[1].clientY;
            return Math.sqrt(x * x + y * y);
        }

        function getTouchMidpoint(touches) {
            return {
                x: (touches[0].clientX + touches[1].clientX) / 2,
                y: (touches[0].clientY + touches[1].clientY) / 2
            };
        }

        function zoomLightboxImage(amount) {
            lightboxScale = Math.min(4, Math.max(1, lightboxScale + amount));
            updateLightboxZoom();
        }

        function updateLightboxZoom() {
            const image = document.getElementById('lightboxImage');
            image.style.transform = `translate3d(${lightboxTranslateX}px, ${lightboxTranslateY}px, 0) scale(${lightboxScale})`;
        }

        function changeLightboxPhoto(direction) {
            const nextIdx = state.currentLightboxIndex + direction;
            if (nextIdx >= 0 && nextIdx < state.displayPhotos.length) {
                openLightbox(nextIdx, direction);
            }
        }

        async function loadPhotoComments(photoId) {
            const comments = document.getElementById('lightboxComments');
            comments.textContent = 'Đang tải bình luận...';
            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'load_comments', folder_id: CONFIG.DRIVE_FOLDER_ID, photo_id: photoId })
                });
                const result = await response.json();
                state.commentCounts[photoId] = Array.isArray(result.data) ? result.data.length : 0;
                updatePhotoCommentBadge(photoId, state.commentCounts[photoId]);
                comments.replaceChildren();
                if (!result.data?.length) {
                    comments.textContent = 'Chưa có bình luận nào.';
                    return;
                }
                result.data.forEach(comment => {
                    const item = document.createElement('div');
                    item.className = 'lightbox-comment';
                    const author = document.createElement('strong');
                    author.textContent = comment.author || (comment.user_id ? 'Người dùng' : 'Khách');
                    const text = document.createElement('span');
                    text.textContent = ': ' + comment.comment_text;
                    item.append(author, text);
                    comments.appendChild(item);
                });
            } catch (error) {
                comments.textContent = 'Không thể tải bình luận.';
            }
        }

        function updatePhotoCommentBadge(photoId, count) {
            document.querySelectorAll('.photo-comment-count').forEach(badge => {
                if (badge.dataset.commentCountFor === String(photoId)) {
                    badge.textContent = `💬 ${count}`;
                    badge.hidden = count < 1;
                }
            });
        }

        async function submitPhotoComment(event) {
            event.preventDefault();
            const photo = state.displayPhotos[state.currentLightboxIndex];
            const input = document.getElementById('lightboxCommentInput');
            const text = input.value.trim();
            if (!photo || !text) return;

            // --- BẮT ĐẦU CẬP NHẬT TỨC THÌ TRỰC TIẾP (OPTIMISTIC UPDATE) ---
            const currentCount = Number(state.commentCounts[photo.id] || 0) + 1;
            state.commentCounts[photo.id] = currentCount;
            updatePhotoCommentBadge(photo.id, currentCount);

            const statCommentsEl = document.getElementById('statComments');
            if (statCommentsEl) {
                const totalCurrent = parseInt(statCommentsEl.textContent, 10) || 0;
                statCommentsEl.textContent = totalCurrent + 1;
            }

            const currentUser = (window.__APP_USER__ || {});
            const authorName = currentUser.name || (currentUser.id ? 'Người dùng' : 'Khách');

            const commentsContainer = document.getElementById('lightboxComments');
            if (commentsContainer) {
                if (commentsContainer.textContent.includes('Chưa có bình luận') || commentsContainer.textContent.includes('Đang tải')) {
                    commentsContainer.replaceChildren();
                }
                const newCommentItem = document.createElement('div');
                newCommentItem.className = 'lightbox-comment';
                const authorEl = document.createElement('strong');
                authorEl.textContent = authorName;
                const textEl = document.createElement('span');
                textEl.textContent = ': ' + text;
                newCommentItem.append(authorEl, textEl);
                commentsContainer.appendChild(newCommentItem);
                commentsContainer.scrollTop = commentsContainer.scrollHeight;
            }

            if (allPhotoComments) {
                allPhotoComments.push({
                    photo_id: photo.id,
                    author: authorName,
                    comment_text: text
                });
                renderCommentSummary(allPhotoComments);
            }

            input.value = '';
            // --- KẾT THÚC CẬP NHẬT TỨC THÌ ---

            try {
                const response = await fetch('photowedding/app.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'save_comment', folder_id: CONFIG.DRIVE_FOLDER_ID, photo_id: photo.id, comment_text: text })
                });
                const result = await response.json();
                if (!response.ok || !result.success) throw new Error('comment failed');
                loadPhotoComments(photo.id);
            } catch (error) {
                showToast('❌ Không thể gửi bình luận');
            }
        }

        function getExportText() {
            const selected = state.photos.filter(photo => state.selectedPhotos.has(String(photo.id)));
            if (!selected.length) return '';
            const digitCounts = getExportDigitCounts();
            if (!digitCounts.length) return '';
            return selected
                .map(photo => formatExportPhoto(photo, digitCounts))
                .filter(Boolean)
                .join(getExportSeparator());
        }

        function getExportDigitCounts() {
            return [...document.querySelectorAll('input[name="exportDigitCount"]:checked')]
                .map(input => Number(input.value))
                .filter(count => [3, 4, 5, 6].includes(count))
                .sort((first, second) => first - second);
        }

        function getExportSeparator() {
            const separatorValue = document.getElementById('exportSeparator').value;
            if (separatorValue === 'custom') {
                return document.getElementById('exportCustomSeparator').value || ', ';
            }
            if (separatorValue === '\\n') return '\n';
            if (separatorValue === '\\t') return '\t';
            return separatorValue;
        }

        function formatExportPhoto(photo, digitCounts) {
            const fileName = String(photo.name || '');
            const digits = (fileName.match(/\d+/g) || []).join('');
            const codes = digits
                ? digitCounts.map(count => digits.slice(-count).padStart(count, '0'))
                : [];
            const includeName = document.getElementById('exportIncludeName').checked;
            const codeText = codes.join(' / ');
            if (includeName) return codeText ? `${codeText} - ${fileName}` : fileName;
            return codeText;
        }

        function updateExportPreview() {
            const preview = document.getElementById('exportPreview');
            if (!preview) return;
            const selected = state.photos
                .filter(photo => state.selectedPhotos.has(String(photo.id)))
                .slice(0, 3);
            const digitCounts = getExportDigitCounts();
            if (!digitCounts.length) {
                preview.textContent = 'Hãy chọn ít nhất một độ dài mã số.';
                return;
            }
            if (!selected.length) {
                preview.textContent = 'Chọn ảnh yêu thích để xem trước.';
                return;
            }
            const examples = selected
                .map(photo => formatExportPhoto(photo, digitCounts))
                .filter(Boolean);
            const separator = getExportSeparator();
            preview.textContent = examples.join(separator) || 'Ảnh đã chọn không có mã số để xuất.';
            if (state.photos.filter(photo => state.selectedPhotos.has(String(photo.id))).length > selected.length) {
                preview.textContent += `${separator}...`;
            }
        }

        function getExportEmptyMessage() {
            if (!getExportDigitCounts().length) return '⚠️ Hãy chọn ít nhất một độ dài mã số';
            const hasSelectedPhotos = state.photos.some(photo => state.selectedPhotos.has(String(photo.id)));
            if (!hasSelectedPhotos) return '⚠️ Chưa có ảnh nào được chọn';
            if (!document.getElementById('exportIncludeName').checked) {
                return '⚠️ Ảnh đã chọn không có mã số; hãy bật tùy chọn kèm tên file';
            }
            return '⚠️ Không có nội dung phù hợp để xuất';
        }

        async function copyExport() {
            if (!ensureAlbumAllowsSave('copy dữ liệu')) return;
            const text = getExportText();
            if (!text) {
                showToast(getExportEmptyMessage());
                return;
            }
            try {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(text);
                } else {
                    const textarea = document.createElement('textarea');
                    textarea.value = text;
                    textarea.style.position = 'fixed';
                    textarea.style.opacity = '0';
                    document.body.appendChild(textarea);
                    textarea.select();
                    document.execCommand('copy');
                    textarea.remove();
                }
                document.getElementById('exportModal').classList.remove('active');
                showToast('✅ Đã copy danh sách ảnh');
            } catch (error) {
                showToast('❌ Không thể copy danh sách');
            }
        }

        async function copySelectedNumbers() {
            if (!ensureAlbumAllowsSave('copy dữ liệu')) return;
            const text = getExportText();
            if (!text) {
                showToast('⚠️ Chưa có ảnh nào được chọn');
                return;
            }
            try {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(text);
                } else {
                    const textarea = document.createElement('textarea');
                    textarea.value = text;
                    textarea.style.position = 'fixed';
                    textarea.style.opacity = '0';
                    document.body.appendChild(textarea);
                    textarea.select();
                    document.execCommand('copy');
                    textarea.remove();
                }
                showCopyDialog(`✅ Đã copy ${state.selectedPhotos.size} số ảnh`);
            } catch (error) {
                showToast('❌ Không thể copy danh sách');
            }
        }

        function getFavoriteFileNames() {
            return state.photos
                .filter(photo => state.selectedPhotos.has(String(photo.id)))
                .map(photo => String(photo.name || '').trim())
                .filter(Boolean);
        }

        function syncHomeQuickFilterSubfolderUI() {
            const autoChecked = Boolean(document.getElementById('quickFilterAutoSubfolder')?.checked);
            const subRow = document.getElementById('quickFilterSubfolderRow');
            const customRow = document.getElementById('quickFilterCustomDestRow');
            if (subRow) subRow.hidden = !autoChecked;
            if (customRow) customRow.hidden = autoChecked;
        }

        async function openQuickFilter() {
            if (!ensureAlbumAllowsSave('lọc và lưu ảnh')) return;
            quickFilterRunId += 1;
            resetActionCounter();

            await sharedSelectionsReady;

            const favoriteFileNames = getFavoriteFileNames();
            const selectedCount = favoriteFileNames.length;
            const summary = document.getElementById('quickFilterSummary');
            const status = document.getElementById('quickFilterStatus');
            const txtArea = document.getElementById('quickFilterTxtArea');
            const txtNameEl = document.getElementById('quickFilterTxtName');
            const subInput = document.getElementById('quickFilterSubfolderName');

            if (txtArea && selectedCount && !txtArea.value.trim()) {
                txtArea.value = favoriteFileNames.join('\n');
                if (txtNameEl) txtNameEl.textContent = `Đang dùng ${selectedCount} ảnh yêu thích`;
            }
            const rawAlbumName = (document.getElementById('albumName')?.textContent || '').trim();
            if (subInput && rawAlbumName && (!subInput.value.trim() || subInput.value.trim() === 'Anh_Da_Chon')) {
                subInput.value = window.PhotoSelectLocalFilter?.sanitizeFolderName(`${rawAlbumName}_Da_Chon`, 'Anh_Da_Chon') || 'Anh_Da_Chon';
            }

            summary.textContent = selectedCount
                ? `${selectedCount} ảnh yêu thích đã được điền sẵn. Bạn cũng có thể chọn file .txt khác để lọc và copy kèm RAW.`
                : 'Chọn file .txt hoặc dán danh sách tên ảnh để lọc và copy kèm file RAW vào thư mục con.';

            status.textContent = window.showDirectoryPicker
                ? ''
                : 'Trình duyệt hiện tại không hỗ trợ chọn thư mục. Hãy dùng Chrome hoặc Edge.';
            status.classList.toggle('error', !window.showDirectoryPicker);
            syncHomeQuickFilterSubfolderUI();
            document.getElementById('quickFilterStart').disabled = false;
            document.getElementById('quickFilterModal').classList.add('active');
        }

        function closeQuickFilter() {
            document.getElementById('quickFilterModal').classList.remove('active');
        }

        async function chooseQuickFilterSource() {
            if (!window.showDirectoryPicker) return;
            try {
                const autoSub = Boolean(document.getElementById('quickFilterAutoSubfolder')?.checked);
                quickFilterSourceHandle = await window.showDirectoryPicker({ mode: autoSub ? 'readwrite' : 'read' });
                const sourceName = document.getElementById('quickFilterSourceName');
                sourceName.textContent = `Đã chọn thư mục: ${quickFilterSourceHandle.name}`;
                sourceName.title = quickFilterSourceHandle.name;
            } catch (error) {
                quickFilterSourceHandle = null;
            }
        }

        async function chooseQuickFilterDestination() {
            if (!window.showDirectoryPicker) return;
            try {
                quickFilterDestinationHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
                const destinationName = document.getElementById('quickFilterDestinationName');
                destinationName.textContent = `Đã chọn thư mục: ${quickFilterDestinationHandle.name}`;
                destinationName.title = quickFilterDestinationHandle.name;
            } catch (error) {
                quickFilterDestinationHandle = null;
            }
        }

        function showQuickFilterStatus(message, isError = false) {
            const status = document.getElementById('quickFilterStatus');
            status.textContent = message;
            status.classList.toggle('error', isError);
        }

        function resetActionCounter() {
            document.getElementById('copiedCount').textContent = '0';
        }

        function downloadQuickFilterErrorReport(missingNames = [], copyErrors = [], generalErrors = []) {
            const lines = [
                'BÁO CÁO LỖI LỌC ẢNH NHANH',
                `Thời gian: ${new Date().toLocaleString('vi-VN')}`,
                ''
            ];
            if (missingNames.length) {
                lines.push(`KHÔNG TÌM THẤY (${missingNames.length}):`);
                missingNames.forEach(name => lines.push(`- ${name}`));
                lines.push('');
            }
            if (copyErrors.length) {
                lines.push(`COPY LỖI (${copyErrors.length}):`);
                copyErrors.forEach(error => lines.push(`- ${error}`));
                lines.push('');
            }
            if (generalErrors.length) {
                lines.push('LỖI HỆ THỐNG:');
                generalErrors.forEach(error => lines.push(`- ${error}`));
            }

            const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = `bao-cao-loi-loc-anh-${Date.now()}.txt`;
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            setTimeout(() => {
                URL.revokeObjectURL(link.href);
                link.remove();
            }, 1200);
        }

        async function startQuickFilter() {
            if (!ensureAlbumAllowsSave('lọc và lưu ảnh')) return;
            resetActionCounter();
            await sharedSelectionsReady;

            const LocalFilter = window.PhotoSelectLocalFilter;
            if (!LocalFilter) {
                showQuickFilterStatus('Không tìm thấy module lọc ảnh cục bộ.', true);
                return;
            }

            const txtValue = document.getElementById('quickFilterTxtArea')?.value || '';
            const entries = txtValue.trim()
                ? LocalFilter.parseTargetList(txtValue)
                : getFavoriteFileNames();

            if (!entries.length) {
                showQuickFilterStatus('Vui lòng chọn file .txt hoặc chọn ít nhất 1 ảnh yêu thích để lọc.', true);
                return;
            }
            if (!quickFilterSourceHandle) {
                showQuickFilterStatus('Vui lòng chọn thư mục chứa ảnh trong máy.', true);
                return;
            }

            const createSubfolderInsideSource = Boolean(document.getElementById('quickFilterAutoSubfolder')?.checked);
            const subfolderName = document.getElementById('quickFilterSubfolderName')?.value || 'Anh_Da_Chon';
            const includeRaw = Boolean(document.getElementById('quickFilterIncludeRaw')?.checked);

            if (!createSubfolderInsideSource && !quickFilterDestinationHandle) {
                showQuickFilterStatus('Vui lòng chọn thư mục lưu hoặc bật tự động tạo thư mục con.', true);
                return;
            }

            const startButton = document.getElementById('quickFilterStart');
            const runId = ++quickFilterRunId;
            startButton.disabled = true;

            try {
                const summary = await LocalFilter.runFilterAndCopy({
                    entries,
                    sourceHandle: quickFilterSourceHandle,
                    destinationHandle: quickFilterDestinationHandle,
                    createSubfolderInsideSource,
                    subfolderName,
                    includeRaw,
                    isCancelled: () => runId !== quickFilterRunId,
                    onProgress: message => {
                        if (runId === quickFilterRunId) showQuickFilterStatus(message);
                    }
                });
                if (summary.cancelled || runId !== quickFilterRunId) return;

                document.getElementById('copiedCount').textContent = `${summary.copiedCount} / ${summary.totalEntries}`;
                if (summary.missingEntries.length || summary.copyErrors.length) {
                    downloadQuickFilterErrorReport(summary.missingEntries, summary.copyErrors);
                }

                const rawLabel = includeRaw ? `, ${summary.rawCount} RAW` : '';
                const missLabel = summary.missingEntries.length ? `, thiếu ${summary.missingEntries.length}` : '';
                showQuickFilterStatus(`Hoàn tất! Khớp ${summary.matchedEntryCount}/${summary.totalEntries} mục → đã copy ${summary.copiedCount} file (${summary.primaryCount} ảnh${rawLabel}) vào "${summary.outputFolderLabel}"${missLabel}.`);
                showToast(`✅ Đã copy ${summary.copiedCount} file vào ${summary.outputFolderLabel}`);
            } catch (error) {
                console.warn('Không thể lọc và copy ảnh.', error);
                downloadQuickFilterErrorReport([], [], [error.message || 'Không thể lọc ảnh']);
                showQuickFilterStatus(error.message || 'Lọc ảnh gặp lỗi. Đã tải báo cáo lỗi .txt.', true);
            } finally {
                if (runId === quickFilterRunId) {
                    startButton.disabled = false;
                }
            }
        }

        function downloadExport() {
            const text = getExportText();
            if (!text) {
                showToast(getExportEmptyMessage());
                return;
            }
            const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'danh-sach-anh.txt';
            a.click();
            document.getElementById('exportModal').classList.remove('active');
            showToast('✅ Đã tải danh sách .txt');
        }

        function openZipSetup() {
            if (!ensureAlbumAllowsSave('tải ảnh')) return;
            resetActionCounter();
            const selected = state.photos.filter(photo => state.selectedPhotos.has(String(photo.id)));
            if (!selected.length) {
                showToast('⚠️ Chưa có ảnh nào được chọn để tải', { force: true });
                return;
            }
            if (isMobileDownloadBlocked()) {
                downloadGuestSelectedPhotos();
                return;
            }
            document.getElementById('zipSetupModal').classList.add('active');
        }

        function closeZipSetup() {
            document.getElementById('zipSetupModal').classList.remove('active');
        }

        async function startZipDownload() {
            if (!ensureAlbumAllowsSave('tải ảnh')) return;
            resetActionCounter();
            const selected = state.photos.filter(photo => state.selectedPhotos.has(String(photo.id)));
            if (!selected.length) {
                showToast('⚠️ Chưa có ảnh nào được chọn', { force: true });
                return;
            }

            document.getElementById('zipSetupModal').classList.remove('active');
            if (selected.length === 1) {
                await downloadOriginalPhotoFile(selected[0]);
                return;
            }
            if (isMobileDownloadBlocked()) {
                await startMobileDirectBatchDownload(selected);
                return;
            }
            document.getElementById('zipProgressModal').classList.add('active');
            await downloadSelectedPhotosAsZip(selected);
        }

        async function downloadSelectedPhotosAsZip(selected) {
            if (!selected.length) return;
            if (zipDownloadInProgress) {
                expandZipProgressFromBackground();
                showToast('⏳ Đang có một tiến trình đóng gói ZIP đang chạy.', { force: true });
                return;
            }

            const currentZipSession = ++zipDownloadSessionId;
            zipDownloadInProgress = true;
            zipRunningInBackground = false;
            const isDesktop = !isMobileDownloadBlocked();
            const button = document.getElementById('toolbarZipBtn');
            const progressModal = document.getElementById('zipProgressModal');
            const zipIconWrap = document.getElementById('zipProgressIcon');
            const manualZipBtn = document.getElementById('zipProgressManualBtn');
            const minimizeBtn = document.getElementById('zipProgressMinimizeBtn');
            const closeBtn = document.getElementById('zipProgressCloseBtn');
            const dock = document.getElementById('zipBackgroundDock');
            const dockIcon = document.getElementById('zipDockIcon');
            const dockTitle = document.getElementById('zipDockTitle');

            if (activeZipBlobUrl) {
                try { URL.revokeObjectURL(activeZipBlobUrl); } catch {}
                activeZipBlobUrl = '';
            }
            if (dock) dock.hidden = true;
            if (dockIcon) {
                dockIcon.classList.remove('is-success', 'is-error');
                const dSym = dockIcon.querySelector('.pf-symbol');
                if (dSym) dSym.textContent = 'folder_zip';
            }
            if (manualZipBtn) {
                manualZipBtn.hidden = true;
                manualZipBtn.href = '#';
            }
            if (minimizeBtn) minimizeBtn.hidden = !isDesktop;
            if (closeBtn) closeBtn.textContent = 'Hủy tải';
            if (zipIconWrap) {
                zipIconWrap.classList.remove('is-success', 'is-error');
                const sym = zipIconWrap.querySelector('.pf-symbol');
                if (sym) sym.textContent = 'folder_zip';
            }
            const albumName = (document.getElementById('customerAlbumTitle')?.textContent || CONFIG.ALBUM_NAME || '').trim() || 'album';
            const archiveName = `${sanitizeZipEntrySegment(albumName, 'album')}.zip`;
            document.getElementById('zipProgressTitle').textContent = 'Đang đóng gói ảnh';
            if (dockTitle) dockTitle.textContent = `Đang nén ${selected.length} ảnh`;
            document.getElementById('zipProgressWarning').textContent = isDesktop
                ? 'Ảnh gốc và cấu trúc thư mục con sẽ được giữ nguyên. Bạn có thể bấm "Thu nhỏ chạy nền" để tiếp tục xem album.'
                : 'Ảnh gốc và cấu trúc thư mục con sẽ được giữ nguyên trong một file ZIP.';
            if (button) button.disabled = true;
            if (progressModal) progressModal.classList.add('active');
            updateZipProgress(0, 'Đang chuẩn bị đóng gói ảnh...');

            let zipSucceeded = false;
            try {
                if (typeof JSZip !== 'function') throw new Error('Thư viện đóng gói ZIP chưa được tải.');

                const results = new Array(selected.length);
                let downloaded = 0;
                let nextIndex = 0;
                const maxConcurrency = isMobileDownloadBlocked() ? 2 : 4;
                const concurrency = Math.min(maxConcurrency, selected.length);
                const fetchZipPhoto = async photo => {
                    if (typeof photo?.fullUrl === 'string' && photo.fullUrl.startsWith('data:')) {
                        const res = await fetch(photo.fullUrl);
                        return res.blob();
                    }
                    const proxyUrl = window.PhotoSelectAPI?.getDriveProxyDownloadUrl?.(photo, photo.name || '') || '';
                    const downloadUrl = proxyUrl
                        ? (proxyUrl.includes('drive_proxy=download') ? `${proxyUrl}${getSharedDownloadQuery()}` : proxyUrl)
                        : `photowedding/app.php?drive_proxy=download&file_id=${encodeURIComponent(photo.id)}${getSharedDownloadQuery()}`;
                    for (let attempt = 0; attempt < 3; attempt += 1) {
                        if (currentZipSession !== zipDownloadSessionId) return null;
                        let response;
                        try {
                            response = await fetch(downloadUrl, { cache: 'no-store', credentials: 'same-origin' });
                        } catch (error) {
                            if (attempt === 2) throw new Error(`Lỗi mạng khi tải ${photo.name || 'ảnh'}: ${error.message || 'không kết nối được'}`);
                            await new Promise(resolve => window.setTimeout(resolve, 400 * (2 ** attempt)));
                            continue;
                        }

                        if (response.ok) {
                            const contentType = response.headers.get('content-type') || '';
                            if (/text\/html/i.test(contentType)) {
                                throw new Error(`Google Drive trả về trang xác nhận thay vì ảnh: ${photo.name || 'ảnh'}`);
                            }
                            const expectedLength = Number(response.headers.get('content-length') || 0);
                            try {
                                const blob = await response.blob();
                                return await verifyCompleteImageBlob(blob, expectedLength, photo.name || '');
                            } catch (integrityErr) {
                                if (attempt === 2) throw integrityErr;
                                await new Promise(resolve => window.setTimeout(resolve, 500 * (2 ** attempt)));
                                continue;
                            }
                        }

                        let errorText = '';
                        try {
                            const cloned = response.clone();
                            const errJson = await cloned.json();
                            errorText = errJson?.error?.message || '';
                        } catch {
                            errorText = await response.text().catch(() => '');
                        }
                        const downloadError = new Error(errorText || `Không thể tải ${photo.name || 'ảnh'} (HTTP ${response.status})`);
                        const canRetry = response.status === 408 || response.status === 429 || response.status >= 500;
                        if (!canRetry || attempt === 2) throw downloadError;
                        await new Promise(resolve => window.setTimeout(resolve, 400 * (2 ** attempt)));
                    }
                    throw new Error(`Không thể tải ${photo.name || 'ảnh'}`);
                };
                const workers = Array.from({ length: concurrency }, async () => {
                    while (true) {
                        if (currentZipSession !== zipDownloadSessionId) return;
                        const currentIndex = nextIndex++;
                        if (currentIndex >= selected.length) return;
                        const photo = selected[currentIndex];
                        const blob = await fetchZipPhoto(photo);
                        if (currentZipSession !== zipDownloadSessionId || !blob) return;
                        results[currentIndex] = {
                            filename: sanitizeZipEntrySegment(photo.name || `anh-${currentIndex + 1}`),
                            folderPath: Array.isArray(photo.folderPath) ? photo.folderPath : [],
                            blob
                        };
                        downloaded += 1;
                        updateZipProgress(Math.round(downloaded / selected.length * 70), `Đã tải ${downloaded}/${selected.length} ảnh gốc`);
                    }
                });
                await Promise.all(workers);
                if (currentZipSession !== zipDownloadSessionId) return;

                const zip = new JSZip();
                const usedEntryNames = new Set();
                results.forEach(item => {
                    if (!item || !item.blob) return;
                    const folderSegments = item.folderPath.map(folder => sanitizeZipEntrySegment(folder, 'thu_muc'));
                    const extensionIndex = item.filename.lastIndexOf('.');
                    const stem = extensionIndex > 0 ? item.filename.slice(0, extensionIndex) : item.filename;
                    const extension = extensionIndex > 0 ? item.filename.slice(extensionIndex) : '';
                    let filename = item.filename;
                    let entryName = [...folderSegments, filename].join('/');
                    let suffix = 1;
                    while (usedEntryNames.has(entryName.toLocaleLowerCase())) {
                        filename = `${stem}_${suffix}${extension}`;
                        entryName = [...folderSegments, filename].join('/');
                        suffix += 1;
                    }
                    usedEntryNames.add(entryName.toLocaleLowerCase());
                    zip.file(entryName, item.blob);
                });

                updateZipProgress(75, 'Đang tạo file ZIP...');
                const archive = await zip.generateAsync(
                    { type: 'blob', mimeType: 'application/zip', compression: 'STORE' },
                    metadata => updateZipProgress(75 + Math.round(metadata.percent * 0.25), 'Đang hoàn tất file ZIP...')
                );
                const url = URL.createObjectURL(archive);
                activeZipBlobUrl = url;
                const link = document.createElement('a');
                link.href = url;
                link.download = archiveName;
                link.rel = 'noopener';
                link.style.display = 'none';
                document.body.appendChild(link);
                link.click();
                window.setTimeout(() => link.remove(), 4000);
                zipSucceeded = true;
                zipDownloadInProgress = false;
                if (minimizeBtn) minimizeBtn.hidden = true;
                if (closeBtn) closeBtn.textContent = 'Đóng';
                if (zipIconWrap) {
                    zipIconWrap.classList.add('is-success');
                    const sym = zipIconWrap.querySelector('.pf-symbol');
                    if (sym) sym.textContent = 'check_circle';
                }
                if (dockIcon) {
                    dockIcon.classList.add('is-success');
                    const dSym = dockIcon.querySelector('.pf-symbol');
                    if (dSym) dSym.textContent = 'check_circle';
                }
                if (dockTitle) dockTitle.textContent = 'Đã tải xong ZIP';
                document.getElementById('zipProgressTitle').textContent = 'Đóng gói hoàn tất';
                updateZipProgress(100, `Đã sẵn sàng ${archiveName} (${formatPhotoBytes(archive.size) || 'ZIP'})`);
                if (manualZipBtn) {
                    manualZipBtn.href = url;
                    manualZipBtn.download = archiveName;
                    manualZipBtn.hidden = false;
                }
                showToast(`✅ Đã tải file ${archiveName}`, { force: true });
            } catch (error) {
                console.error(error);
                zipDownloadInProgress = false;
                if (minimizeBtn) minimizeBtn.hidden = true;
                if (closeBtn) closeBtn.textContent = 'Đóng';
                if (zipIconWrap) {
                    zipIconWrap.classList.add('is-error');
                    const sym = zipIconWrap.querySelector('.pf-symbol');
                    if (sym) sym.textContent = 'error';
                }
                if (dockIcon) {
                    dockIcon.classList.add('is-error');
                    const dSym = dockIcon.querySelector('.pf-symbol');
                    if (dSym) dSym.textContent = 'error';
                }
                if (dockTitle) dockTitle.textContent = 'Lỗi đóng gói ZIP';
                document.getElementById('zipProgressTitle').textContent = 'Không thể đóng gói ZIP';
                document.getElementById('zipProgressStatus').textContent = error.message || 'Đã xảy ra lỗi không xác định.';
                if (zipRunningInBackground) {
                    expandZipProgressFromBackground();
                }
                showToast(`❌ Không thể tải ZIP: ${error.message || 'vui lòng thử lại'}`, { force: true });
            } finally {
                if (currentZipSession === zipDownloadSessionId) {
                    zipDownloadInProgress = false;
                }
                if (button) button.disabled = false;
                resetActionCounter();
                // Tự động đóng popup / thanh chạy nền sau khi tải ZIP xong
                if (zipSucceeded) {
                    const closeDelay = zipRunningInBackground ? 2800 : 1400;
                    window.setTimeout(() => {
                        if (currentZipSession === zipDownloadSessionId) {
                            closeZipProgressModal();
                        }
                    }, closeDelay);
                }
            }
        }

        async function uploadFavoritePhotosToDrive() {
            if (!ensureAlbumAllowsSave('sao chép / lưu ảnh')) return;
            const selected = state.photos.filter(photo => state.selectedPhotos.has(String(photo.id)));
            const folderLinkInput = document.getElementById('driveUploadFolderLink');
            const rawFolderValue = (folderLinkInput?.value || '').trim();
            const folderId = extractFolderIdFromUrl(rawFolderValue) || (CONFIG.DRIVE_FOLDER_ID || '').trim();

            if (!selected.length) {
                showDriveUploadStatus('Chưa có ảnh nào được chọn để upload.', true);
                return;
            }

            if (!folderId) {
                showDriveUploadStatus('Vui lòng nhập link thư mục đích hợp lệ.', true);
                return;
            }

            const button = document.getElementById('driveUploadStart');
            button.disabled = true;
            showDriveUploadStatus(`Đang chuẩn bị sao chép ${selected.length} ảnh...`);

            try {
                let copiedCount = 0;
                for (const [index, photo] of selected.entries()) {
                    showDriveUploadStatus(`Đang sao chép ảnh ${index + 1}/${selected.length}: ${photo.name}`);
                    const response = await fetch(CONFIG.COPY_SCRIPT_URL, {
                        method: 'POST',
                        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                        body: JSON.stringify({
                            folderId,
                            photoIds: [photo.id],
                            photoNames: [photo.name]
                        })
                    });
                    const responseText = await response.text();
                    let result = null;
                    try {
                        result = responseText.trim() !== '' ? JSON.parse(responseText) : null;
                    } catch (parseError) {
                        throw new Error(`Ảnh ${photo.name}: phản hồi không hợp lệ từ Apps Script.`);
                    }
                    if (!result) {
                        throw new Error(response.ok
                            ? `Ảnh ${photo.name}: Apps Script không trả về kết quả.`
                            : `Ảnh ${photo.name}: Apps Script lỗi HTTP ${response.status}.`);
                    }
                    if (!response.ok || !result.success || Number(result.copied || 0) !== 1) {
                        throw new Error(result.message || `Không thể sao chép ảnh ${photo.name}.`);
                    }
                    copiedCount += 1;
                }

                showDriveUploadStatus(`Đã sao chép ${copiedCount}/${selected.length} ảnh vào thư mục ẢNH YÊU THÍCH.`);
                showToast(`✅ Đã sao chép ${copiedCount}/${selected.length} ảnh`);
                setTimeout(() => closeDriveUploadModal(), 600);
            } catch (error) {
                showDriveUploadStatus(error.message || 'Không thể upload ảnh.', true);
            } finally {
                button.disabled = false;
            }
        }

        function openDriveUploadModal() {
            if (!ensureAlbumAllowsSave('sao chép / lưu ảnh')) return;
            const input = document.getElementById('driveUploadFolderLink');
            const folderId = (CONFIG.DRIVE_FOLDER_ID || '').trim();
            input.value = folderId ? `https://drive.google.com/drive/folders/${folderId}` : '';
            showDriveUploadStatus('');
            document.getElementById('driveUploadModal').classList.add('active');
            input.focus();
        }

        function closeDriveUploadModal() {
            document.getElementById('driveUploadModal').classList.remove('active');
        }

        function closeDrivePermissionGuide() {
            document.getElementById('drivePermissionGuideModal').classList.remove('active');
        }

        function showDriveUploadStatus(message, isError = false) {
            const status = document.getElementById('driveUploadStatus');
            status.textContent = message;
            status.classList.toggle('error', isError);
            status.classList.toggle('success', !isError && message.trim() !== '');
        }

        function triggerDirectDownload(blob, filename) {
            if (!ensureAlbumAllowsSave('lưu ảnh')) return;
            const url = URL.createObjectURL(blob);
            const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

            if (isIOS) {
                const popup = window.open(url, '_blank', 'noopener,noreferrer');
                if (!popup) {
                    window.location.href = url;
                }
                setTimeout(() => URL.revokeObjectURL(url), 1500);
                return;
            }

            const link = document.createElement('a');
            link.href = url;
            link.download = filename;
            link.rel = 'noopener';
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            setTimeout(() => {
                link.remove();
                URL.revokeObjectURL(url);
            }, 1500);
        }

        function updateZipProgress(percent, status) {
            const progress = Math.max(0, Math.min(100, Math.round(percent)));
            document.getElementById('zipProgressFill').style.width = `${progress}%`;
            document.getElementById('zipProgressPercent').textContent = `${progress}%`;
            document.getElementById('zipProgressStatus').textContent = status;
            document.getElementById('zipProgressTrack').setAttribute('aria-valuenow', progress);
            const dockFill = document.getElementById('zipDockFill');
            const dockStatus = document.getElementById('zipDockStatus');
            if (dockFill) dockFill.style.width = `${progress}%`;
            if (dockStatus) dockStatus.textContent = `${progress}% · ${status}`;
        }

        function showToast(msg, { force = false } = {}) {
            if (!force && CONFIG.IS_SHARED_ALBUM && isGuestSharedView()) return;
            document.querySelectorAll('.toast').forEach(el => el.remove());
            const toast = document.createElement('div');
            toast.className = 'toast';
            toast.textContent = msg;
            document.body.appendChild(toast);
            setTimeout(() => toast.remove(), 2800);
        }

        function showCopyDialog(message) {
            document.querySelector('.copy-dialog')?.remove();
            const dialog = document.createElement('div');
            dialog.className = 'copy-dialog';
            dialog.textContent = message;
            document.body.appendChild(dialog);
            setTimeout(() => dialog.remove(), 1000);
        }
    