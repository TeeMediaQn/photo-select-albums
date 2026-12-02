/**
 * TEEMEDIA – Photography Portfolio 2.0
 * Editorial exhibition & dynamic Google Drive / Firebase hydration (VI / EN).
 */
(function initTeemediaPortfolio(global) {
    const params = new URLSearchParams(global.location.search);
    if (params.has('share') || params.has('folder')) return;

    if (!document.getElementById('portfolioHomeRoot')) return;

    const API = global.PhotoSelectAPI;
    if (!API) return;

    const PREVIEW_DRAFT_KEY = 'teemediaPortfolioPreviewDraft_v1';
    const LANG_STORAGE_KEY = 'teemediaPortfolioLang_v1';
    const isPreviewMode = params.get('preview') === '1';

    const CATEGORY_LABELS = {
        PORTRAIT: { vi: 'CHÂN DUNG', en: 'PORTRAIT' },
        EVENT: { vi: 'SỰ KIỆN', en: 'EVENT' },
        'TRAVEL & LANDSCAPE': { vi: 'DU LỊCH & PHONG CẢNH', en: 'TRAVEL & LANDSCAPE' },
        LIFESTYLE: { vi: 'ĐỜI THƯỜNG', en: 'LIFESTYLE' },
        WEDDING: { vi: 'PHÓNG SỰ CƯỚI', en: 'WEDDING' },
        GRADUATION: { vi: 'KỶ YẾU', en: 'GRADUATION' },
        SPORTS: { vi: 'THỂ THAO', en: 'SPORTS' }
    };

    const I18N = {
        vi: {
            navCollections: 'BỘ SƯU TẬP',
            navGallery: 'ẢNH ĐÃ CHỤP',
            navAbout: 'GIỚI THIỆU',
            navContact: 'LIÊN HỆ',
            heroKicker: 'PicflowPro · Nhiếp Ảnh Nghệ Thuật & Kể Chuyện Bằng Hình Ảnh',
            heroDesc: 'Không gian triển lãm nhiếp ảnh tối giản và tinh tế — giúp bạn chọn nhanh bộ ảnh đúng với nhu cầu từ chân dung, phóng sự cưới, kỷ yếu đến sự kiện.',
            heroCta: 'KHÁM PHÁ BỘ SƯU TẬP',
            statCollections: 'Bộ sưu tập',
            statFrames: 'Khung hình',
            collectionsEyebrow: 'Chọn Theo Nhu Cầu',
            collectionsTitle: 'Bộ Sưu Tập Nổi Bật',
            collectionsLead: 'Khám phá từng chủ đề chụp ảnh tại PicflowPro. Chạm vào bộ sưu tập phù hợp với nhu cầu của bạn để xem toàn bộ tác phẩm bên dưới.',
            loadingCollections: 'Đang tải các bộ sưu tập...',
            emptyCollections: 'Hiện chưa có bộ sưu tập nào được xuất bản lên Portfolio.',
            galleryEyebrowAll: 'Góc Nhìn Thực Tế',
            galleryTitleAll: 'Một Số Ảnh Theo Thể Loại Đã Chụp',
            galleryDescAll: 'Xem nhanh một số khung hình thực tế trong các thể loại PicflowPro đã chụp, hoặc chọn riêng từng bộ sưu tập bên trên.',
            galleryDescAlbum: 'Chạm vào từng bức ảnh để thưởng thức ở chế độ toàn màn hình.',
            loadingPhotos: 'Đang tải tác phẩm...',
            emptyPhotos: 'Chưa có khung hình nào trong bộ sưu tập này.',
            framesUnit: 'ẢNH',
            viewCollection: 'Xem bộ ảnh →',
            viewingCollection: 'Đang xem bộ ảnh ↓',
            allTab: 'Tất cả',
            aboutEyebrow: 'Về PicflowPro',
            aboutTitle: 'Nhiếp Ảnh Nghệ Thuật & Kể Chuyện Bằng Hình Ảnh',
            aboutQuote: '“Mỗi khung hình đều giữ lại một khoảng lặng, một nhịp thở và một câu chuyện sống mãi cùng thời gian.”',
            aboutCopy1: '<strong>PicflowPro</strong> theo đuổi ngôn ngữ nhiếp ảnh tối giản và giàu tính điện ảnh — nơi bố cục tinh gọn, sắc độ trầm ấm và cảm xúc chân thực luôn được đặt lên hàng đầu.',
            aboutCopy2: 'Từ chân dung nghệ thuật, phóng sự cưới, lễ tốt nghiệp cho đến sự kiện và hành trình du lịch, mỗi bộ sưu tập được biên tập như một ấn phẩm triển lãm độc bản dành riêng cho bạn.',
            pillar1Label: 'Triết lý',
            pillar1Value: 'Tối Giản Sang Trọng',
            pillar2Label: 'Góc nhìn',
            pillar2Value: 'Kể Chuyện Tinh Tế',
            pillar3Label: 'Cam kết',
            pillar3Value: 'Ánh Sáng Vượt Thời Gian',
            contactEyebrow: 'Liên Hệ PicflowPro Studio',
            contactTitle: 'Bắt Đầu Câu Chuyện Hình Ảnh Của Bạn',
            contactLead: 'Liên hệ trực tiếp với Studio để được tư vấn gói chụp, ý tưởng bộ ảnh hoặc đặt lịch chụp riêng theo nhu cầu.',
            contactCta: 'Gửi Lời Nhắn Nhanh',
            chatToggle: 'Tư Vấn · Zalo',
            chatSub: 'Liên hệ hotline hoặc gửi lời nhắn trực tiếp bên dưới.',
            chatZalo: 'Chat qua Zalo',
            chatEmpty: 'Chia sẻ cùng Studio nhu cầu chụp ảnh hoặc lịch dự kiến của bạn.',
            chatPlaceholder: 'Nội dung lời nhắn...',
            chatSend: 'Gửi tin nhắn'
        },
        en: {
            navCollections: 'COLLECTIONS',
            navGallery: 'GALLERY',
            navAbout: 'ABOUT',
            navContact: 'CONTACT',
            heroKicker: 'PicflowPro · Creative Photography & Visual Storytelling',
            heroDesc: 'A refined exhibition space crafted to help you browse curated collections first — from portraits, weddings and graduations to editorial events.',
            heroCta: 'EXPLORE COLLECTIONS',
            statCollections: 'Collections',
            statFrames: 'Curated Frames',
            collectionsEyebrow: 'Curated By Need',
            collectionsTitle: 'Featured Collections',
            collectionsLead: 'Explore photography collections by theme. Select any collection below to view its curated gallery frames.',
            loadingCollections: 'Loading collections...',
            emptyCollections: 'No collections have been published to the portfolio yet.',
            galleryEyebrowAll: 'Selected Moments',
            galleryTitleAll: 'Moments Across Genres',
            galleryDescAll: 'Browse real photographs captured by PicflowPro across our photography genres, or filter by collection.',
            galleryDescAlbum: 'Tap any photograph to experience it in full-screen lightbox mode.',
            loadingPhotos: 'Loading photographs...',
            emptyPhotos: 'No frames available in this collection yet.',
            framesUnit: 'FRAMES',
            viewCollection: 'View Collection →',
            viewingCollection: 'Viewing Collection ↓',
            allTab: 'All',
            aboutEyebrow: 'About PicflowPro',
            aboutTitle: 'Creative Photography & Visual Storytelling',
            aboutQuote: '“Every frame holds a silence, a breath, and a story that outlives the moment.”',
            aboutCopy1: '<strong>PicflowPro</strong> embraces minimal luxury and cinematic visual storytelling — prioritizing clean composition, warm tonal depth, and honest emotion.',
            aboutCopy2: 'From intimate portraits, weddings, and graduations to events and travel narratives, every album is curated as a timeless visual exhibition.',
            pillar1Label: 'Philosophy',
            pillar1Value: 'Minimal Luxury',
            pillar2Label: 'Approach',
            pillar2Value: 'Editorial Eye',
            pillar3Label: 'Promise',
            pillar3Value: 'Timeless Light',
            contactEyebrow: 'Contact Studio',
            contactTitle: 'Begin Your Visual Story',
            contactLead: 'Connect directly with Studio to discuss creative concepts, packages, or reserve your upcoming session.',
            contactCta: 'Send Direct Note',
            chatToggle: 'Inquiry · Zalo',
            chatSub: 'Reach us or leave a direct message below.',
            chatZalo: 'Chat via Zalo',
            chatEmpty: 'Share your photography needs or preferred dates with Studio.',
            chatPlaceholder: 'Write your message...',
            chatSend: 'Send Message'
        }
    };

    function getSavedLang() {
        try {
            const val = localStorage.getItem(LANG_STORAGE_KEY);
            return val === 'en' ? 'en' : 'vi';
        } catch {
            return 'vi';
        }
    }

    const state = {
        lang: getSavedLang(),
        studio: {
            name: 'PicflowPro Studio',
            phone: '0901 234 567',
            email: 'contact@picflowpro.com',
            zalo: '0901234567',
            facebook: 'https://facebook.com',
            instagram: 'https://instagram.com'
        },
        albums: [],
        photos: [],
        activeCategoryFilter: 'ALL',
        activeAlbumId: 'all',
        lightboxIndex: -1,
        visibleLightboxPhotos: [],
        touchStartX: 0,
        touchStartY: 0
    };

    function t(key) {
        return I18N[state.lang]?.[key] ?? I18N.vi[key] ?? '';
    }

    function getCategoryLabel(code) {
        const pair = CATEGORY_LABELS[String(code || '').toUpperCase()] || CATEGORY_LABELS.PORTRAIT;
        return pair[state.lang] || pair.vi;
    }

    function toAlbumSlug(value) {
        return String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[\u0111\u0110]/g, 'd')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    function inferAlbumCategory(album) {
        const explicit = String(album?.category || '').trim().toUpperCase();
        if (explicit && CATEGORY_LABELS[explicit]) return explicit;
        const name = String(album?.album_name || '').toLowerCase();
        if (/cưới|wedding|gia tiên|pre-wedding|bride|groom/.test(name)) return 'WEDDING';
        if (/kỷ yếu|graduation|tốt nghiệp/.test(name)) return 'GRADUATION';
        if (/sự kiện|event|hội nghị|tiệc/.test(name)) return 'EVENT';
        if (/du lịch|travel|landscape|đà lạt|biển|núi/.test(name)) return 'TRAVEL & LANDSCAPE';
        if (/thể thao|sport/.test(name)) return 'SPORTS';
        if (/lifestyle|đời thường|street/.test(name)) return 'LIFESTYLE';
        return 'PORTRAIT';
    }

    function applyStaticLanguage() {
        document.documentElement.lang = state.lang;
        document.querySelectorAll('[data-i18n]').forEach(el => {
            const key = el.getAttribute('data-i18n');
            const val = t(key);
            if (!val) return;
            if (val.includes('<strong>')) el.innerHTML = val;
            else el.textContent = val;
        });

        const chatInput = document.getElementById('adminChatInput');
        if (chatInput) chatInput.placeholder = t('chatPlaceholder');

        document.querySelectorAll('#tmLangSwitch .tm-lang-btn').forEach(btn => {
            const isActive = btn.dataset.lang === state.lang;
            btn.classList.toggle('is-active', isActive);
            btn.setAttribute('aria-pressed', String(isActive));
        });
    }

    function setLanguage(lang) {
        state.lang = lang === 'en' ? 'en' : 'vi';
        try { localStorage.setItem(LANG_STORAGE_KEY, state.lang); } catch {}
        applyStaticLanguage();
        renderCollectionCategoryTabs();
        renderAlbumCards();
        renderFilterTabs();
        renderGalleryHeading();
        renderPhotoGallery();
        if (state.lightboxIndex >= 0) {
            openPortfolioLightbox(state.lightboxIndex);
        }
    }

    function initHeaderAndNav() {
        const header = document.getElementById('tmHeader');
        const mobileBtn = document.getElementById('tmMobileMenuBtn');
        const nav = document.getElementById('tmPrimaryNav');

        const syncScroll = () => {
            if (!header) return;
            header.classList.toggle('is-scrolled', global.scrollY > 40);
        };
        syncScroll();
        global.addEventListener('scroll', syncScroll, { passive: true });

        mobileBtn?.addEventListener('click', () => {
            const open = nav?.classList.toggle('is-open');
            mobileBtn.setAttribute('aria-expanded', String(Boolean(open)));
        });

        nav?.querySelectorAll('a').forEach(link => {
            link.addEventListener('click', () => {
                nav.classList.remove('is-open');
                mobileBtn?.setAttribute('aria-expanded', 'false');
            });
        });

        document.querySelectorAll('#tmLangSwitch .tm-lang-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                setLanguage(btn.dataset.lang || 'vi');
            });
        });
    }

    function hydrateHeroAndAboutMedia() {
        const heroImg = document.getElementById('tmHeroMainImage');
        const aboutImg = document.getElementById('tmAboutImage');
        const primaryCover = state.albums[0]?.coverPhoto || state.photos[0] || null;
        const secondaryPhoto = state.albums[1]?.coverPhoto || state.photos[Math.min(2, Math.max(0, state.photos.length - 1))] || primaryCover;

        if (heroImg && primaryCover) {
            heroImg.onload = () => heroImg.classList.add('is-loaded');
            API.bindDriveImage(heroImg, primaryCover, 'full', () => heroImg.classList.add('is-loaded'));
            heroImg.alt = `${primaryCover.albumName || 'PicflowPro'} — Every Frame. A Story.`;
        }
        if (aboutImg && secondaryPhoto) {
            API.bindDriveImage(aboutImg, secondaryPhoto, 'full');
            aboutImg.alt = `${secondaryPhoto.albumName || 'PicflowPro'} Editorial`;
        }
    }

    function renderStatsAndStudioInfo() {
        const albumStat = document.getElementById('portfolioAlbumCountStat');
        const photoStat = document.getElementById('portfolioPhotoCountStat');
        const phoneEl = document.getElementById('portfolioContactPhone');
        const emailTextEl = document.getElementById('portfolioContactEmailText');
        const emailLinkEl = document.getElementById('portfolioContactEmail');
        const fbLinkEl = document.getElementById('portfolioContactFacebook');
        const igLinkEl = document.getElementById('portfolioContactInstagram');

        if (albumStat) albumStat.textContent = String(state.albums.length).padStart(2, '0');
        if (photoStat) photoStat.textContent = String(state.photos.length).padStart(2, '0');

        const cleanStudioName = String(state.studio.name || 'PicflowPro').trim() || 'PicflowPro';
        const cleanStudioLogo = String(state.studio.logo || '').trim();
        const brandEl = document.querySelector('.tm-brand');
        const wordmarkEl = document.querySelector('.tm-brand-wordmark');
        if (wordmarkEl) wordmarkEl.textContent = cleanStudioName;
        if (brandEl && cleanStudioLogo) {
            let logoImg = brandEl.querySelector('.tm-brand-custom-logo');
            if (!logoImg) {
                logoImg = document.createElement('img');
                logoImg.className = 'tm-brand-custom-logo';
                logoImg.alt = cleanStudioName;
                logoImg.style.cssText = 'width:34px;height:34px;border-radius:8px;object-fit:cover;margin-right:.6rem;vertical-align:middle;';
                brandEl.style.display = 'inline-flex';
                brandEl.style.alignItems = 'center';
                brandEl.insertBefore(logoImg, brandEl.firstChild);
            }
            logoImg.src = cleanStudioLogo;
        }
        if (cleanStudioName && cleanStudioName !== 'PicflowPro') {
            document.title = `${cleanStudioName} — Portfolio & Bộ Sưu Tập Ảnh`;
        }

        const cleanPhone = state.studio.phone || '0901 234 567';
        const cleanEmail = state.studio.email || 'contact@picflowpro.com';
        const cleanZalo = String(state.studio.zalo || cleanPhone || '0901234567').replace(/\D+/g, '') || '0901234567';

        if (phoneEl) phoneEl.textContent = cleanPhone;
        if (emailTextEl) emailTextEl.textContent = cleanEmail;
        if (emailLinkEl) emailLinkEl.href = `mailto:${cleanEmail}`;
        if (fbLinkEl && state.studio.facebook) fbLinkEl.href = state.studio.facebook;
        if (igLinkEl && state.studio.instagram) igLinkEl.href = state.studio.instagram;

        document.querySelectorAll('[data-studio-zalo-link]').forEach(link => {
            link.href = `https://zalo.me/${cleanZalo}`;
        });
    }

    function syncAlbumQueryUrl() {
        if (!global.history?.replaceState) return;
        try {
            const nextUrl = new URL(global.location.href);
            nextUrl.searchParams.delete('album');
            if (isPreviewMode) nextUrl.searchParams.set('preview', '1');
            if (state.activeAlbumId !== 'all') {
                const matched = state.albums.find(a => String(a.id) === String(state.activeAlbumId));
                const slug = toAlbumSlug(matched?.album_name || '') || String(state.activeAlbumId);
                if (slug) nextUrl.searchParams.set('album', slug);
            }
            const query = nextUrl.searchParams.toString();
            global.history.replaceState(null, '', `${nextUrl.pathname}${query ? `?${query}` : ''}${nextUrl.hash || ''}`);
        } catch {}
    }

    function selectPortfolioAlbum(albumId, scrollToGallery = true, syncUrl = true) {
        state.activeAlbumId = String(albumId || 'all');
        if (syncUrl) syncAlbumQueryUrl();
        renderAlbumCards();
        renderFilterTabs();
        renderGalleryHeading();
        renderPhotoGallery();
        if (scrollToGallery) {
            document.getElementById('portfolioGallerySection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    function renderGalleryHeading() {
        const eyebrowEl = document.getElementById('portfolioGalleryEyebrow');
        const titleEl = document.getElementById('portfolioGalleryTitle');
        const descEl = document.getElementById('portfolioGalleryDesc');
        if (state.activeAlbumId === 'all') {
            if (eyebrowEl) eyebrowEl.textContent = t('galleryEyebrowAll');
            if (titleEl) titleEl.textContent = t('galleryTitleAll');
            if (descEl) descEl.textContent = t('galleryDescAll');
            return;
        }
        const activeAlbum = state.albums.find(a => String(a.id) === String(state.activeAlbumId));
        if (!activeAlbum) return;
        if (eyebrowEl) eyebrowEl.textContent = `${getCategoryLabel(activeAlbum.categoryCode)} · ${activeAlbum.photoCount} ${t('framesUnit')}`;
        if (titleEl) titleEl.textContent = activeAlbum.album_name || 'Collection';
        if (descEl) {
            descEl.textContent = activeAlbum.description || t('galleryDescAlbum');
        }
    }

    function getFeaturedAlbums() {
        return state.albums.filter(a => a.isFeatured !== false);
    }

    function renderCollectionCategoryTabs() {
        const container = document.getElementById('tmCollectionCategoryTabs');
        if (!container) return;
        const featuredList = getFeaturedAlbums();
        const uniqueCodes = [];
        featuredList.forEach(a => {
            if (a.categoryCode && !uniqueCodes.includes(a.categoryCode)) {
                uniqueCodes.push(a.categoryCode);
            }
        });
        if (uniqueCodes.length <= 1) {
            container.hidden = true;
            return;
        }
        container.hidden = false;
        container.replaceChildren();

        const tabs = [
            { code: 'ALL', label: `${t('allTab')} (${featuredList.length})` },
            ...uniqueCodes.map(code => {
                const count = featuredList.filter(a => a.categoryCode === code).length;
                return { code, label: `${getCategoryLabel(code)} (${count})` };
            })
        ];

        tabs.forEach(tab => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `tm-collection-filter-btn${state.activeCategoryFilter === tab.code ? ' is-active' : ''}`;
            btn.textContent = tab.label;
            btn.addEventListener('click', () => {
                state.activeCategoryFilter = tab.code;
                renderCollectionCategoryTabs();
                renderAlbumCards();
            });
            container.appendChild(btn);
        });
    }

    function renderAlbumCards() {
        const container = document.getElementById('portfolioAlbumsGrid');
        if (!container) return;

        const featuredList = getFeaturedAlbums();
        const visibleAlbums = state.activeCategoryFilter === 'ALL'
            ? featuredList
            : featuredList.filter(a => a.categoryCode === state.activeCategoryFilter);

        if (!visibleAlbums.length) {
            container.innerHTML = `<div class="tm-empty">${t('emptyCollections')}</div>`;
            return;
        }

        container.replaceChildren();
        visibleAlbums.forEach((album, idx) => {
            const isActive = String(state.activeAlbumId) === String(album.id);
            const card = document.createElement('article');
            card.className = `tm-collection-card${isActive ? ' is-active' : ''}`;

            const media = document.createElement('div');
            media.className = 'tm-collection-media';
            const coverPhoto = album.coverPhoto || album.samples[0] || null;
            if (coverPhoto) {
                const img = document.createElement('img');
                img.className = 'tm-collection-cover';
                img.alt = album.album_name || 'PicflowPro Collection Cover';
                img.loading = idx < 2 ? 'eager' : 'lazy';
                img.decoding = 'async';
                API.bindDriveImage(img, coverPhoto, 'full');
                media.appendChild(img);
            }

            const vignette = document.createElement('div');
            vignette.className = 'tm-collection-vignette';
            vignette.setAttribute('aria-hidden', 'true');

            const topBar = document.createElement('div');
            topBar.className = 'tm-collection-top-bar';
            const indexLabel = document.createElement('span');
            indexLabel.className = 'tm-collection-index';
            indexLabel.textContent = String(idx + 1).padStart(2, '0');
            const badge = document.createElement('span');
            badge.className = 'tm-collection-badge';
            badge.textContent = getCategoryLabel(album.categoryCode);
            topBar.append(indexLabel, badge);

            media.append(vignette, topBar);
            card.appendChild(media);

            const extraThumbs = (album.samples || [])
                .filter(p => !coverPhoto || String(p.id) !== String(coverPhoto.id))
                .slice(0, 3);
            if (extraThumbs.length >= 2) {
                const strip = document.createElement('div');
                strip.className = 'tm-collection-thumbs';
                extraThumbs.forEach(sample => {
                    const thumbBox = document.createElement('div');
                    thumbBox.className = 'tm-collection-thumb';
                    const tImg = document.createElement('img');
                    tImg.alt = album.album_name || 'Preview';
                    tImg.loading = 'lazy';
                    tImg.decoding = 'async';
                    API.bindDriveImage(tImg, sample, 'thumb');
                    thumbBox.appendChild(tImg);
                    strip.appendChild(thumbBox);
                });
                card.appendChild(strip);
            }

            const body = document.createElement('div');
            body.className = 'tm-collection-body';

            const metaLine = document.createElement('div');
            metaLine.className = 'tm-collection-meta-line';
            metaLine.innerHTML = `<span>${getCategoryLabel(album.categoryCode)}</span><span>${String(album.photoCount).padStart(2, '0')} ${t('framesUnit')}</span>`;

            const title = document.createElement('h3');
            title.className = 'tm-collection-title';
            title.textContent = album.album_name || 'Bộ sưu tập';
            body.append(metaLine, title);

            if (album.description) {
                const desc = document.createElement('p');
                desc.className = 'tm-collection-desc';
                desc.textContent = album.description;
                body.appendChild(desc);
            }

            const footer = document.createElement('div');
            footer.className = 'tm-collection-footer';
            const cta = document.createElement('button');
            cta.type = 'button';
            cta.className = 'tm-collection-cta';
            cta.textContent = isActive ? t('viewingCollection') : t('viewCollection');
            cta.addEventListener('click', e => {
                e.stopPropagation();
                selectPortfolioAlbum(album.id, true);
            });
            const rule = document.createElement('span');
            rule.className = 'tm-collection-rule';
            rule.setAttribute('aria-hidden', 'true');
            footer.append(cta, rule);
            body.appendChild(footer);

            card.appendChild(body);
            card.addEventListener('click', () => selectPortfolioAlbum(album.id, true));
            container.appendChild(card);
        });
    }

    function renderFilterTabs() {
        const container = document.getElementById('portfolioFilterTabs');
        if (!container) return;
        container.replaceChildren();
        const tabs = [
            { id: 'all', label: `${t('allTab')} (${state.photos.length})` },
            ...state.albums.map(a => ({ id: String(a.id), label: `${a.album_name} (${a.photoCount})` }))
        ];
        tabs.forEach(tab => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `tm-filter-tab${state.activeAlbumId === tab.id ? ' is-active' : ''}`;
            btn.textContent = tab.label;
            btn.addEventListener('click', () => selectPortfolioAlbum(tab.id, false));
            container.appendChild(btn);
        });
    }

    function getFilteredPortfolioPhotos() {
        return state.activeAlbumId === 'all'
            ? state.photos
            : state.photos.filter(p => String(p.portfolioAlbumId) === String(state.activeAlbumId));
    }

    function renderPhotoGallery() {
        const grid = document.getElementById('portfolioPhotoGrid');
        if (!grid) return;
        const photos = getFilteredPortfolioPhotos();
        if (!photos.length) {
            grid.innerHTML = `<div class="tm-empty">${t('emptyPhotos')}</div>`;
            return;
        }
        grid.replaceChildren();
        photos.forEach((photo, idx) => {
            const tile = document.createElement('figure');
            tile.className = 'tm-photo-tile';

            const img = document.createElement('img');
            img.alt = photo.albumName || 'PicflowPro Photograph';
            img.loading = idx < 6 ? 'eager' : 'lazy';
            img.decoding = 'async';
            API.bindDriveImage(img, photo, 'thumb');

            tile.appendChild(img);
            tile.addEventListener('click', () => openLightboxFromList(photos, idx));
            grid.appendChild(tile);
        });
    }

    function openLightboxFromList(list, index) {
        if (!Array.isArray(list) || !list.length || index < 0 || index >= list.length) return;
        state.visibleLightboxPhotos = list;
        openPortfolioLightbox(index);
    }

    function openPortfolioLightbox(index) {
        const photos = state.visibleLightboxPhotos;
        if (!photos.length || index < 0 || index >= photos.length) return;
        state.lightboxIndex = index;
        const photo = photos[index];
        const modal = document.getElementById('portfolioLightbox');
        const img = document.getElementById('portfolioLightboxImg');
        const title = document.getElementById('portfolioLightboxTitle');
        const counter = document.getElementById('portfolioLightboxCounter');
        if (!modal || !img) return;
        API.bindDriveImage(img, photo, 'full');
        img.alt = photo.albumName || 'PicflowPro Photograph';
        if (title) {
            const cat = photo.categoryCode ? getCategoryLabel(photo.categoryCode) : '';
            title.textContent = `${photo.albumName || 'PicflowPro'}${cat ? ` · ${cat}` : ''}`;
        }
        if (counter) {
            counter.textContent = `${String(index + 1).padStart(2, '0')} / ${String(photos.length).padStart(2, '0')}`;
        }
        modal.classList.add('is-open');
    }

    function closePortfolioLightbox() {
        document.getElementById('portfolioLightbox')?.classList.remove('is-open');
        state.lightboxIndex = -1;
    }

    function stepLightbox(delta) {
        if (!state.visibleLightboxPhotos.length) return;
        const next = (state.lightboxIndex + delta + state.visibleLightboxPhotos.length) % state.visibleLightboxPhotos.length;
        openPortfolioLightbox(next);
    }

    function openChatWidget() {
        const chatToggle = document.getElementById('adminChatToggle');
        const chatInput = document.getElementById('adminChatInput');
        const chatContainer = document.getElementById('adminChat');
        if (chatContainer && !chatContainer.classList.contains('open')) {
            chatToggle?.click();
        }
        chatInput?.focus();
    }

    function bindChatEvents() {
        const chatContainer = document.getElementById('adminChat');
        const toggleBtn = document.getElementById('adminChatToggle');
        const form = document.getElementById('adminChatForm');
        const input = document.getElementById('adminChatInput');
        const messagesEl = document.getElementById('adminChatMessages');
        const statusEl = document.getElementById('adminChatMessage');
        if (!chatContainer || !toggleBtn || !form) return;

        toggleBtn.addEventListener('click', () => {
            const isOpen = chatContainer.classList.toggle('open');
            toggleBtn.setAttribute('aria-expanded', String(isOpen));
        });

        form.addEventListener('submit', async event => {
            event.preventDefault();
            const message = String(input?.value || '').trim();
            if (!message) {
                if (statusEl) statusEl.textContent = state.lang === 'en' ? 'Please enter your message.' : 'Vui lòng nhập nội dung tin nhắn.';
                return;
            }
            if (statusEl) statusEl.textContent = state.lang === 'en' ? 'Sending to PicflowPro...' : 'Đang gửi cho PicflowPro...';
            try {
                const { ok, result } = await API.callJson({
                    action: 'send_chat_message',
                    message,
                    report_type: 'portfolio_inquiry'
                });
                if (!ok || !result?.success) {
                    throw new Error(result?.message || 'Không thể gửi tin nhắn.');
                }
                if (messagesEl) {
                    const bubble = document.createElement('div');
                    bubble.className = 'admin-chat-item is-user';
                    bubble.textContent = message;
                    messagesEl.appendChild(bubble);
                    messagesEl.scrollTop = messagesEl.scrollHeight;
                }
                if (input) input.value = '';
                if (statusEl) statusEl.textContent = state.lang === 'en' ? 'Sent to PicflowPro.' : 'Đã gửi lời nhắn tới PicflowPro.';
            } catch (err) {
                if (statusEl) statusEl.textContent = err.message || 'Không thể gửi tin nhắn.';
            }
        });
    }

    function bindPortfolioEvents() {
        document.getElementById('portfolioLightboxClose')?.addEventListener('click', closePortfolioLightbox);
        document.getElementById('portfolioLightbox')?.addEventListener('click', e => {
            if (e.target.id === 'portfolioLightbox') closePortfolioLightbox();
        });
        document.getElementById('portfolioLightboxPrev')?.addEventListener('click', () => stepLightbox(-1));
        document.getElementById('portfolioLightboxNext')?.addEventListener('click', () => stepLightbox(1));

        const lightbox = document.getElementById('portfolioLightbox');
        lightbox?.addEventListener('touchstart', e => {
            const touch = e.changedTouches[0];
            state.touchStartX = touch.clientX;
            state.touchStartY = touch.clientY;
        }, { passive: true });
        lightbox?.addEventListener('touchend', e => {
            const touch = e.changedTouches[0];
            const dx = touch.clientX - state.touchStartX;
            const dy = touch.clientY - state.touchStartY;
            if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
            stepLightbox(dx < 0 ? 1 : -1);
        }, { passive: true });

        document.getElementById('portfolioOpenChatBtn')?.addEventListener('click', openChatWidget);
        document.addEventListener('keydown', e => {
            const modal = document.getElementById('portfolioLightbox');
            if (!modal?.classList.contains('is-open')) return;
            if (e.key === 'Escape') closePortfolioLightbox();
            else if (e.key === 'ArrowLeft') stepLightbox(-1);
            else if (e.key === 'ArrowRight') stepLightbox(1);
        });
    }

    function applyPortfolioPayload(rawAlbums, rawPhotos) {
        const photos = (Array.isArray(rawPhotos) ? rawPhotos : []).map(p => ({
            ...p,
            id: String(p.id),
            portfolioAlbumId: String(p.portfolio_album_id || p.folder_id || ''),
            albumName: String(p.album_name || p.albumName || 'Bộ sưu tập')
        }));

        const photosByAlbum = new Map();
        photos.forEach(p => {
            const key = p.portfolioAlbumId;
            const list = photosByAlbum.get(key) || [];
            list.push(p);
            photosByAlbum.set(key, list);
        });

        const albums = (Array.isArray(rawAlbums) ? rawAlbums : [])
            .map(a => {
                const aid = String(a.id || a.folder_id || '');
                const catCode = inferAlbumCategory(a);
                const samples = (Array.isArray(a.photos) && a.photos.length
                    ? a.photos
                    : (photosByAlbum.get(aid) || photosByAlbum.get(String(a.folder_id || '')) || [])
                ).map(p => ({
                    ...p,
                    id: String(p.id),
                    portfolioAlbumId: aid,
                    albumName: a.album_name,
                    categoryCode: catCode
                }));
                const coverPhoto = samples.find(s => String(s.id) === String(a.cover_photo_id || '')) || a.cover_photo || samples[0] || null;
                return {
                    ...a,
                    id: aid,
                    categoryCode: catCode,
                    isFeatured: a.featured === undefined ? true : Boolean(a.featured),
                    description: String(a.description || '').trim(),
                    order: Number(a.order || 999),
                    samples,
                    coverPhoto,
                    photoCount: samples.length
                };
            })
            .filter(a => a.visible !== false && a.samples.length > 0)
            .sort((a, b) => (a.order - b.order));

        const validIds = new Set(albums.map(a => a.id));
        const flattened = [];
        albums.forEach(a => {
            a.samples.forEach(p => {
                if (validIds.has(a.id)) flattened.push(p);
            });
        });

        state.albums = albums;
        state.photos = flattened;
    }

    async function bootPortfolio() {
        initHeaderAndNav();
        applyStaticLanguage();
        bindChatEvents();
        bindPortfolioEvents();

        let loadedFromPreview = false;
        if (isPreviewMode) {
            try {
                let draft;
                if (API.isCloudAlbumMode()) {
                    const response = await API.callJson({action:'load_portfolio_draft'});
                    if (response.ok) draft = response.result.draft;
                } else {
                    draft = JSON.parse(localStorage.getItem(PREVIEW_DRAFT_KEY) || 'null');
                }
                if (draft) {
                    const banner = document.getElementById('portfolioPreviewBanner');
                    if (banner) {
                        banner.hidden = false;
                        document.body.classList.add('has-preview-banner');
                    }
                    if (draft?.studio) state.studio = { ...state.studio, ...draft.studio };
                    applyPortfolioPayload(draft?.albums || [], draft?.photos || []);
                    loadedFromPreview = true;
                }
            } catch {}
        }

        if (!loadedFromPreview) {
            try {
                const { ok, result } = await API.callJson({ action: 'load_public_portfolio' });
                if (ok && result?.success) {
                    if (result.studio) state.studio = { ...state.studio, ...result.studio };
                    applyPortfolioPayload(result.albums || [], result.photos || []);
                }
            } catch (err) {
                console.warn('Không thể tải Portfolio từ server:', err);
            }

            if (!state.albums.length && typeof API.getActiveCloudUrl === 'function') {
                const cloudBase = API.getActiveCloudUrl();
                if (cloudBase) {
                    try {
                        const cloudRes = await fetch(`${cloudBase}/workspace/portfolio.json`, { cache: 'no-store' });
                        if (cloudRes.ok) {
                            const cloudPortfolio = await cloudRes.json();
                            if (cloudPortfolio && (cloudPortfolio.albums || cloudPortfolio.photos)) {
                                applyPortfolioPayload(cloudPortfolio.albums || [], cloudPortfolio.photos || []);
                            }
                        }
                    } catch {}
                }
            }
        }

        const requestedAlbum = toAlbumSlug(params.get('album') || '') || (params.get('album') || '').trim().toLowerCase();
        if (requestedAlbum && requestedAlbum !== 'all') {
            const matchedAlbum = state.albums.find(a =>
                String(a.id).toLowerCase() === requestedAlbum
                || toAlbumSlug(a.album_name || '') === requestedAlbum
            );
            if (matchedAlbum) {
                state.activeAlbumId = String(matchedAlbum.id);
            }
        }

        renderStatsAndStudioInfo();
        hydrateHeroAndAboutMedia();
        renderCollectionCategoryTabs();
        renderAlbumCards();
        renderFilterTabs();
        renderGalleryHeading();
        renderPhotoGallery();

        if (requestedAlbum && state.activeAlbumId !== 'all') {
            requestAnimationFrame(() => {
                document.getElementById('portfolioGallerySection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootPortfolio);
    } else {
        bootPortfolio();
    }
})(window);
