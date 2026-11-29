/**
 * Picflow Unified SDK & Data Engine
 * - Seamlessly operates in Cloudflare Pages Mode (/api/...) and Local/Mock Mode (LocalStorage/IndexedDB)
 * - Guarantees zero downtime and instant local preview without external server dependencies.
 */
(function (global) {
    'use strict';

    const STORAGE_KEY = 'picflow_saas_db_v1';
    const SESSION_KEY = 'picflow_session_v1';

    // Seed Data
    const INITIAL_DB = {
        plans: [
            {
                id: 'free',
                name: 'Starter Free',
                price: 0,
                storage_limit_mb: 2048,
                max_albums: 3,
                max_photos_per_album: 200,
                features: ['2 GB lưu trữ đám mây', 'Tối đa 3 Albums', 'Giao diện chọn ảnh cơ bản', 'Tải danh sách text']
            },
            {
                id: 'pro',
                name: 'Pro Studio (Phổ biến)',
                price: 299000,
                storage_limit_mb: 51200,
                max_albums: 50,
                max_photos_per_album: 2000,
                features: ['50 GB R2 siêu tốc', '50 Albums hoạt động', 'Xuất file Lightroom .txt', 'Tùy biến Logo Studio', 'Bảo vệ mã PIN album', 'Tải file ZIP ảnh chọn']
            },
            {
                id: 'business',
                name: 'Business Max VIP',
                price: 799000,
                storage_limit_mb: 512000,
                max_albums: 9999,
                max_photos_per_album: 10000,
                features: ['500 GB R2 không giới hạn', 'Không giới hạn Albums', 'Tên miền riêng custom domain', 'Băng thông VIP toàn cầu', 'CRM Quản lý khách hàng & hợp đồng']
            }
        ],
        studios: [
            {
                id: 1,
                slug: 'studio-a',
                name: 'Studio A - Áo Cưới Paris',
                email: 'admin@studio-a.vn',
                password_hash: '123456',
                phone: '0901 234 567',
                address: '123 Hai Bà Trưng, Quận 1, TP.HCM',
                plan_id: 'pro',
                status: 'active', // 'active' | 'suspended'
                storage_used_bytes: 14200000000, // ~13.2 GB
                storage_limit_mb: 51200,
                logo_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120&auto=format&fit=crop&q=80',
                created_at: '2026-10-15 08:30:00'
            },
            {
                id: 2,
                slug: 'teemedia',
                name: 'TeeMedia Wedding & Cinematography',
                email: 'studio@teemedia.vn',
                password_hash: '123456',
                phone: '0386 038 930',
                address: '81 Ngô Mây, TP. Quy Nhơn',
                plan_id: 'business',
                status: 'active',
                storage_used_bytes: 42100000000, // ~39.2 GB
                storage_limit_mb: 512000,
                logo_url: '',
                created_at: '2026-09-01 10:00:00'
            },
            {
                id: 3,
                slug: 'lumina-photo',
                name: 'Lumina Bridal Studio',
                email: 'contact@lumina.vn',
                password_hash: '123456',
                phone: '0912 345 678',
                address: 'Hà Nội',
                plan_id: 'free',
                status: 'suspended',
                storage_used_bytes: 2010000000, // ~1.87 GB
                storage_limit_mb: 2048,
                logo_url: '',
                created_at: '2026-11-01 14:20:00'
            }
        ],
        albums: [
            {
                id: 101,
                studio_id: 1,
                title: 'Pre-Wedding Minh & Lan - Đà Lạt Mộng Mơ',
                slug: 'minh-lan-dalat',
                client_name: 'Trần Minh & Ngọc Lan',
                client_phone: '0987 654 321',
                shoot_date: '2026-11-20',
                cover_photo_url: 'https://images.unsplash.com/photo-1519741497674-611481863552?w=800&auto=format&fit=crop&q=80',
                description: 'Bộ ảnh cưới thực hiện tại Đồi Thông và Hồ Tuyền Lâm.',
                pin_code: '',
                allow_download: 1,
                max_selections: 30,
                status: 'active',
                is_submitted: 1,
                submitted_at: '2026-11-25 15:30:00',
                created_at: '2026-11-21 09:00:00'
            },
            {
                id: 102,
                studio_id: 1,
                title: 'Tiệc Cưới & Lễ Gia Tiên - Hoàng Anh & Mai Chi',
                slug: 'hoanganh-maichi-wedding',
                client_name: 'Hoàng Anh & Mai Chi',
                client_phone: '0909 888 777',
                shoot_date: '2026-11-28',
                cover_photo_url: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=800&auto=format&fit=crop&q=80',
                description: 'Lễ thành hôn trang trọng tại White Palace.',
                pin_code: '1234',
                allow_download: 1,
                max_selections: 50,
                status: 'active',
                is_submitted: 0,
                submitted_at: null,
                created_at: '2026-11-28 20:00:00'
            },
            {
                id: 103,
                studio_id: 1,
                title: 'Concept Beauty Studio - Minimalist 2026',
                slug: 'beauty-minimalist-2026',
                client_name: 'Vũ Thảo Vy',
                client_phone: '0938 222 111',
                shoot_date: '2026-11-26',
                cover_photo_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=800&auto=format&fit=crop&q=80',
                description: 'Chụp chân dung nghệ thuật phong cách Hàn Quốc.',
                pin_code: '',
                allow_download: 0,
                max_selections: 15,
                status: 'active',
                is_submitted: 0,
                submitted_at: null,
                created_at: '2026-11-26 14:00:00'
            }
        ],
        photos: [
            { id: 1001, studio_id: 1, album_id: 101, filename: 'ML_001.JPG', file_url: 'https://images.unsplash.com/photo-1519741497674-611481863552?w=1600&auto=format&fit=crop&q=80', category: 'Đồi Thông', file_size_bytes: 8420000 },
            { id: 1002, studio_id: 1, album_id: 101, filename: 'ML_002.JPG', file_url: 'https://images.unsplash.com/photo-1583939003579-730e3918a45a?w=1600&auto=format&fit=crop&q=80', category: 'Đồi Thông', file_size_bytes: 9120000 },
            { id: 1003, studio_id: 1, album_id: 101, filename: 'ML_003.JPG', file_url: 'https://images.unsplash.com/photo-1465495976277-4387d4b0b4c6?w=1600&auto=format&fit=crop&q=80', category: 'Hồ Tuyền Lâm', file_size_bytes: 8750000 },
            { id: 1004, studio_id: 1, album_id: 101, filename: 'ML_004.JPG', file_url: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=1600&auto=format&fit=crop&q=80', category: 'Hồ Tuyền Lâm', file_size_bytes: 10450000 },
            { id: 1005, studio_id: 1, album_id: 101, filename: 'ML_005.JPG', file_url: 'https://images.unsplash.com/photo-1537633552985-df8429e8048b?w=1600&auto=format&fit=crop&q=80', category: 'Hoàng Hôn', file_size_bytes: 9840000 },
            { id: 1006, studio_id: 1, album_id: 101, filename: 'ML_006.JPG', file_url: 'https://images.unsplash.com/photo-1520854221256-17451cc331bf?w=1600&auto=format&fit=crop&q=80', category: 'Hoàng Hôn', file_size_bytes: 8900000 },
            { id: 1007, studio_id: 1, album_id: 102, filename: 'HA_001.JPG', file_url: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=1600&auto=format&fit=crop&q=80', category: 'Gia Tiên', file_size_bytes: 7500000 },
            { id: 1008, studio_id: 1, album_id: 102, filename: 'HA_002.JPG', file_url: 'https://images.unsplash.com/photo-1583939003579-730e3918a45a?w=1600&auto=format&fit=crop&q=80', category: 'Gia Tiên', file_size_bytes: 8200000 },
            { id: 1009, studio_id: 1, album_id: 103, filename: 'VY_001.JPG', file_url: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=1600&auto=format&fit=crop&q=80', category: 'Studio', file_size_bytes: 6500000 }
        ],
        selections: [
            { id: 1, album_id: 101, photo_id: 1001, is_favorite: 1, note: 'Tấm này ánh sáng rất đẹp, in ảnh cổng 60x90 giúp em nhé!' },
            { id: 2, album_id: 101, photo_id: 1003, is_favorite: 1, note: 'Chỉnh tone ấm và thon mặt cô dâu một xíu ạ.' },
            { id: 3, album_id: 101, photo_id: 1005, is_favorite: 1, note: 'Lấy vào trang đôi của album photobook.' }
        ],
        customers: [
            { id: 1, studio_id: 1, name: 'Trần Minh & Ngọc Lan', phone: '0987 654 321', email: 'minhlan@gmail.com', package_name: 'Gói Chụp Cưới Ngoại Cảnh Đà Lạt', shoot_date: '2026-11-20', budget: 25000000, status: 'retouching', notes: 'Khách đã gửi danh sách chọn ảnh, đang retouch 30 ảnh cổng và album.' },
            { id: 2, studio_id: 1, name: 'Hoàng Anh & Mai Chi', phone: '0909 888 777', email: 'hoanganh@gmail.com', package_name: 'Gói Tiệc Cưới Trọn Gói', shoot_date: '2026-11-28', budget: 18500000, status: 'selecting', notes: 'Đã gửi link chọn ảnh ngày 28/11, chờ cô dâu chốt.' },
            { id: 3, studio_id: 1, name: 'Vũ Thảo Vy', phone: '0938 222 111', email: 'thaovy@gmail.com', package_name: 'Chân dung Beauty Studio', shoot_date: '2026-11-26', budget: 9500000, status: 'shooting', notes: 'Hẹn trả ảnh demo vào cuối tuần.' }
        ]
    };

    function loadLocalDb() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_DB));
                return JSON.parse(JSON.stringify(INITIAL_DB));
            }
            return JSON.parse(raw);
        } catch {
            return JSON.parse(JSON.stringify(INITIAL_DB));
        }
    }

    function saveLocalDb(db) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    }

    function syncCloudApi(path, method = 'POST', body = null) {
        if (global.location.protocol === 'file:') return;
        try {
            const opts = { method, headers: { 'Content-Type': 'application/json' } };
            if (body) opts.body = JSON.stringify(body);
            global.fetch(path, opts).catch(() => {});
        } catch {}
    }

    // Session Management
    function getSession() {
        try {
            return JSON.parse(sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY) || 'null');
        } catch {
            return null;
        }
    }

    function setSession(session, persist = false) {
        const str = JSON.stringify(session);
        sessionStorage.setItem(SESSION_KEY, str);
        if (persist) localStorage.setItem(SESSION_KEY, str);
    }

    function clearSession() {
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SESSION_KEY);
    }

    // Helper: format bytes
    function formatBytes(bytes, decimals = 2) {
        if (!bytes || bytes <= 0) return '0 B';
        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
    }

    function formatCurrency(amount) {
        return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount || 0);
    }

    // Public SDK Object
    const Picflow = {
        formatBytes,
        formatCurrency,
        getSession,
        setSession,
        clearSession,

        // Auth
        async login(email, password) {
            // Check Super Admin
            if (email === 'admin@picflow.dev' && password === 'admin123') {
                const session = {
                    role: 'superadmin',
                    user: { id: 0, name: 'Picflow Super Admin', email },
                    token: 'token_sa_' + Date.now()
                };
                setSession(session);
                return { success: true, session };
            }

            // Check Studio
            const db = loadLocalDb();
            const studio = db.studios.find(s => s.email.toLowerCase() === email.toLowerCase() && s.password_hash === password);
            if (studio) {
                if (studio.status === 'suspended') {
                    throw new Error('Tài khoản Studio này đã bị khóa. Vui lòng liên hệ Admin hệ thống Picflow!');
                }
                const session = {
                    role: 'studio',
                    studio: { ...studio },
                    token: 'token_st_' + studio.id + '_' + Date.now()
                };
                setSession(session);
                return { success: true, session };
            }

            throw new Error('Email hoặc mật khẩu không chính xác!');
        },

        // --- SUPER ADMIN APIS ---
        async getStudios() {
            const db = loadLocalDb();
            return db.studios.map(s => {
                const plan = db.plans.find(p => p.id === s.plan_id) || {};
                const albums = db.albums.filter(a => a.studio_id === s.id);
                return {
                    ...s,
                    plan_name: plan.name || s.plan_id,
                    plan_storage_limit: plan.storage_limit_mb || s.storage_limit_mb,
                    album_count: albums.length
                };
            });
        },

        async createStudio(data) {
            const db = loadLocalDb();
            const cleanSlug = String(data.slug || '').toLowerCase().trim().replace(/[^a-z0-9_-]/g, '-');
            if (db.studios.some(s => s.slug === cleanSlug)) {
                throw new Error(`Slug studio "${cleanSlug}" đã tồn tại! Vui lòng chọn slug khác.`);
            }
            if (db.studios.some(s => s.email.toLowerCase() === data.email.toLowerCase().trim())) {
                throw new Error(`Email "${data.email}" đã được đăng ký cho một studio khác!`);
            }

            const plan = db.plans.find(p => p.id === data.plan_id) || db.plans[0];
            const newStudio = {
                id: Date.now(),
                slug: cleanSlug,
                name: data.name.trim(),
                email: data.email.trim(),
                password_hash: data.password || '123456',
                phone: data.phone || '',
                address: data.address || '',
                plan_id: plan.id,
                status: 'active',
                storage_used_bytes: 0,
                storage_limit_mb: plan.storage_limit_mb,
                logo_url: data.logo_url || '',
                created_at: new Date().toISOString().replace('T', ' ').slice(0, 19)
            };

            db.studios.unshift(newStudio);
            saveLocalDb(db);
            syncCloudApi('/api/admin/studios', 'POST', {
                slug: cleanSlug,
                name: newStudio.name,
                email: newStudio.email,
                password: newStudio.password_hash,
                phone: newStudio.phone,
                plan_id: newStudio.plan_id
            });
            return newStudio;
        },

        async toggleStudioStatus(studioId, newStatus) {
            const db = loadLocalDb();
            const studio = db.studios.find(s => s.id === Number(studioId));
            if (!studio) throw new Error('Không tìm thấy Studio');
            studio.status = newStatus || (studio.status === 'active' ? 'suspended' : 'active');
            saveLocalDb(db);
            syncCloudApi('/api/admin/studios', 'PUT', { id: studio.id, status: studio.status });
            return studio;
        },

        async updateStudioPlan(studioId, planId) {
            const db = loadLocalDb();
            const studio = db.studios.find(s => s.id === Number(studioId));
            const plan = db.plans.find(p => p.id === planId);
            if (!studio || !plan) throw new Error('Studio hoặc Gói dịch vụ không hợp lệ');
            studio.plan_id = plan.id;
            studio.storage_limit_mb = plan.storage_limit_mb;
            saveLocalDb(db);
            syncCloudApi('/api/admin/studios', 'PUT', { id: studio.id, plan_id: plan.id });
            return studio;
        },

        async deleteStudio(studioId) {
            const db = loadLocalDb();
            db.studios = db.studios.filter(s => s.id !== Number(studioId));
            db.albums = db.albums.filter(a => a.studio_id !== Number(studioId));
            db.photos = db.photos.filter(p => p.studio_id !== Number(studioId));
            db.customers = db.customers.filter(c => c.studio_id !== Number(studioId));
            saveLocalDb(db);
            syncCloudApi('/api/admin/studios?id=' + encodeURIComponent(studioId), 'DELETE');
            return true;
        },

        async getPlans() {
            const db = loadLocalDb();
            return db.plans;
        },

        async savePlan(planData) {
            const db = loadLocalDb();
            const idx = db.plans.findIndex(p => p.id === planData.id);
            if (idx >= 0) {
                db.plans[idx] = { ...db.plans[idx], ...planData };
            } else {
                db.plans.push(planData);
            }
            saveLocalDb(db);
            return true;
        },

        async getSystemMetrics() {
            const db = loadLocalDb();
            const totalStudios = db.studios.length;
            const activeStudios = db.studios.filter(s => s.status === 'active').length;
            const suspendedStudios = totalStudios - activeStudios;
            const totalStorageUsedBytes = db.studios.reduce((acc, s) => acc + (s.storage_used_bytes || 0), 0);
            const totalStorageLimitMb = db.studios.reduce((acc, s) => acc + (s.storage_limit_mb || 0), 0);
            const totalAlbums = db.albums.length;
            const totalPhotos = db.photos.length;

            return {
                total_studios: totalStudios,
                active_studios: activeStudios,
                suspended_studios: suspendedStudios,
                total_storage_used_bytes: totalStorageUsedBytes,
                total_storage_limit_mb: totalStorageLimitMb,
                total_albums: totalAlbums,
                total_photos: totalPhotos,
                studios_usage: db.studios.map(s => ({
                    id: s.id,
                    name: s.name,
                    slug: s.slug,
                    status: s.status,
                    storage_used_bytes: s.storage_used_bytes,
                    storage_limit_mb: s.storage_limit_mb
                })).sort((a, b) => b.storage_used_bytes - a.storage_used_bytes)
            };
        },

        // --- STUDIO ADMIN APIS ---
        async getStudioBySlug(slug) {
            const db = loadLocalDb();
            const studio = db.studios.find(s => s.slug.toLowerCase() === String(slug).toLowerCase());
            if (!studio) throw new Error(`Không tìm thấy Studio với slug "${slug}"`);
            const plan = db.plans.find(p => p.id === studio.plan_id) || {};
            return { ...studio, plan };
        },

        async getAlbums(studioSlug) {
            const db = loadLocalDb();
            const studio = db.studios.find(s => s.slug.toLowerCase() === String(studioSlug).toLowerCase());
            if (!studio) return [];

            return db.albums.filter(a => a.studio_id === studio.id).map(a => {
                const photos = db.photos.filter(p => p.album_id === a.id);
                const selections = db.selections.filter(s => s.album_id === a.id && s.is_favorite);
                return {
                    ...a,
                    photo_count: photos.length,
                    selected_count: selections.length
                };
            }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
        },

        async createAlbum(data) {
            const db = loadLocalDb();
            const studio = db.studios.find(s => s.slug.toLowerCase() === String(data.studio_slug).toLowerCase());
            if (!studio) throw new Error('Studio không hợp lệ');

            const slug = (data.title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-') + '-' + Date.now().toString(36)).replace(/^-+|-+$/g, '');

            const newAlbum = {
                id: Date.now(),
                studio_id: studio.id,
                title: data.title.trim(),
                slug: slug,
                client_name: data.client_name || '',
                client_phone: data.client_phone || '',
                shoot_date: data.shoot_date || new Date().toISOString().slice(0, 10),
                cover_photo_url: data.cover_photo_url || 'https://images.unsplash.com/photo-1519741497674-611481863552?w=800&auto=format&fit=crop&q=80',
                description: data.description || '',
                pin_code: data.pin_code || '',
                allow_download: data.allow_download ?? 1,
                max_selections: Number(data.max_selections) || 0,
                status: 'active',
                is_submitted: 0,
                submitted_at: null,
                created_at: new Date().toISOString().replace('T', ' ').slice(0, 19)
            };

            db.albums.unshift(newAlbum);
            saveLocalDb(db);
            return newAlbum;
        },

        async updateAlbum(albumData) {
            const db = loadLocalDb();
            const idx = db.albums.findIndex(a => a.id === Number(albumData.id));
            if (idx === -1) throw new Error('Không tìm thấy album');
            db.albums[idx] = { ...db.albums[idx], ...albumData };
            saveLocalDb(db);
            return db.albums[idx];
        },

        async deleteAlbum(albumId) {
            const db = loadLocalDb();
            const aId = Number(albumId);
            // Calculate storage freed
            const removedPhotos = db.photos.filter(p => p.album_id === aId);
            const freedBytes = removedPhotos.reduce((sum, p) => sum + (p.file_size_bytes || 0), 0);

            const album = db.albums.find(a => a.id === aId);
            if (album) {
                const studio = db.studios.find(s => s.id === album.studio_id);
                if (studio) {
                    studio.storage_used_bytes = Math.max(0, (studio.storage_used_bytes || 0) - freedBytes);
                }
            }

            db.albums = db.albums.filter(a => a.id !== aId);
            db.photos = db.photos.filter(p => p.album_id !== aId);
            db.selections = db.selections.filter(s => s.album_id !== aId);
            saveLocalDb(db);
            return true;
        },

        async uploadPhotoFile(studioId, albumId, fileObj) {
            const db = loadLocalDb();
            const sId = Number(studioId);
            const aId = Number(albumId);

            // Read preview via FileReader
            return new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = (e) => {
                    const dataUrl = e.target.result;
                    const newPhoto = {
                        id: Date.now() + Math.floor(Math.random() * 1000),
                        studio_id: sId,
                        album_id: aId,
                        filename: fileObj.name || `PHOTO_${Date.now()}.JPG`,
                        file_url: dataUrl,
                        thumbnail_url: dataUrl,
                        file_size_bytes: fileObj.size || 5000000,
                        category: fileObj.category || 'Tất cả',
                        created_at: new Date().toISOString().replace('T', ' ').slice(0, 19)
                    };

                    db.photos.push(newPhoto);

                    // Update studio storage
                    const studio = db.studios.find(s => s.id === sId);
                    if (studio) {
                        studio.storage_used_bytes = (studio.storage_used_bytes || 0) + (fileObj.size || 5000000);
                    }

                    // Set cover if album has none
                    const album = db.albums.find(a => a.id === aId);
                    if (album && (!album.cover_photo_url || album.cover_photo_url.includes('unsplash'))) {
                        album.cover_photo_url = dataUrl;
                    }

                    saveLocalDb(db);
                    resolve(newPhoto);
                };
                reader.readAsDataURL(fileObj);
            });
        },

        async getAlbumSelections(albumId) {
            const db = loadLocalDb();
            const aId = Number(albumId);
            const selections = db.selections.filter(s => s.album_id === aId && s.is_favorite);
            const photosWithSelection = selections.map(s => {
                const photo = db.photos.find(p => p.id === s.photo_id) || {};
                return {
                    ...s,
                    filename: photo.filename || `IMG_${s.photo_id}.JPG`,
                    file_url: photo.file_url || '',
                    category: photo.category || 'Chung'
                };
            });

            const filenames = photosWithSelection.map(s => s.filename);
            return {
                total_selected: photosWithSelection.length,
                selections: photosWithSelection,
                export: {
                    filenames,
                    lightroom_text: filenames.join('\n'),
                    lightroom_comma: filenames.join(', ')
                }
            };
        },

        async getCustomers(studioSlug) {
            const db = loadLocalDb();
            const studio = db.studios.find(s => s.slug.toLowerCase() === String(studioSlug).toLowerCase());
            if (!studio) return [];
            return db.customers.filter(c => c.studio_id === studio.id).sort((a, b) => b.id - a.id);
        },

        async saveCustomer(custData, studioSlug) {
            const db = loadLocalDb();
            const studio = db.studios.find(s => s.slug.toLowerCase() === String(studioSlug).toLowerCase());
            if (!studio) throw new Error('Studio không hợp lệ');

            if (custData.id) {
                const idx = db.customers.findIndex(c => c.id === Number(custData.id));
                if (idx !== -1) {
                    db.customers[idx] = { ...db.customers[idx], ...custData };
                    saveLocalDb(db);
                    return db.customers[idx];
                }
            }

            const newCust = {
                id: Date.now(),
                studio_id: studio.id,
                name: custData.name,
                phone: custData.phone || '',
                email: custData.email || '',
                package_name: custData.package_name || '',
                shoot_date: custData.shoot_date || '',
                budget: Number(custData.budget) || 0,
                status: custData.status || 'lead',
                notes: custData.notes || '',
                created_at: new Date().toISOString().replace('T', ' ').slice(0, 19)
            };
            db.customers.unshift(newCust);
            saveLocalDb(db);
            return newCust;
        },

        async deleteCustomer(id) {
            const db = loadLocalDb();
            db.customers = db.customers.filter(c => c.id !== Number(id));
            saveLocalDb(db);
            return true;
        },

        // --- CLIENT PORTAL APIS ---
        async getClientAlbum(studioSlug, albumSlugOrId) {
            const db = loadLocalDb();
            const studio = db.studios.find(s => s.slug.toLowerCase() === String(studioSlug).toLowerCase());
            if (!studio) throw new Error('Không tìm thấy Studio này trên hệ thống Picflow.');

            if (studio.status === 'suspended') {
                const err = new Error('Studio hiện đang tạm ngưng hoạt động hoặc bảo trì. Vui lòng liên hệ trực tiếp với Studio!');
                err.isSuspended = true;
                throw err;
            }

            const album = db.albums.find(a => 
                a.studio_id === studio.id && (String(a.id) === String(albumSlugOrId) || a.slug === String(albumSlugOrId))
            );
            if (!album) throw new Error('Không tìm thấy Album ảnh này.');

            const photos = db.photos.filter(p => p.album_id === album.id).map(p => {
                const sel = db.selections.find(s => s.album_id === album.id && s.photo_id === p.id);
                return {
                    ...p,
                    is_favorite: sel ? sel.is_favorite : 0,
                    note: sel ? sel.note : ''
                };
            });

            return {
                studio: {
                    name: studio.name,
                    slug: studio.slug,
                    phone: studio.phone,
                    address: studio.address,
                    logo_url: studio.logo_url
                },
                album,
                photos
            };
        },

        async submitClientSelections(albumId, selectionsList, isFinal = false) {
            const db = loadLocalDb();
            const aId = Number(albumId);

            // Remove previous selections for this album
            db.selections = db.selections.filter(s => s.album_id !== aId);

            // Add new selections
            for (const item of selectionsList) {
                if (item.is_favorite || item.note) {
                    db.selections.push({
                        id: Date.now() + Math.floor(Math.random() * 10000),
                        album_id: aId,
                        photo_id: Number(item.photo_id),
                        is_favorite: item.is_favorite ? 1 : 0,
                        note: item.note || ''
                    });
                }
            }

            if (isFinal) {
                const album = db.albums.find(a => a.id === aId);
                if (album) {
                    album.is_submitted = 1;
                    album.submitted_at = new Date().toISOString().replace('T', ' ').slice(0, 19);
                }
            }

            saveLocalDb(db);
            return { success: true, count: selectionsList.filter(s => s.is_favorite).length };
        }
    };

    global.Picflow = Picflow;
})(window);
