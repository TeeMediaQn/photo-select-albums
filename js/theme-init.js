(function initEarlyThemeAndBrand() {
    try {
        const savedSettings = JSON.parse(localStorage.getItem('photoSelectInterfaceSettings') || '{}');
        const savedDashboardTheme = localStorage.getItem('photoSelectDashboardTheme');
        const savedLegacyTheme = localStorage.getItem('photoSelectTheme');
        const theme = savedSettings.theme === 'dark' || savedSettings.theme === 'sage'
            ? savedSettings.theme
            : (savedDashboardTheme === 'dark' || savedDashboardTheme === 'light'
                ? (savedDashboardTheme === 'dark' ? 'dark' : 'sage')
                : (savedLegacyTheme === 'dark' ? 'dark' : 'sage'));
        document.documentElement.dataset.dashboardTheme = theme === 'dark' ? 'dark' : 'light';
        const applyBodyThemeAttr = () => {
            if (document.body) {
                document.body.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'sage');
            }
        };
        if (document.body) applyBodyThemeAttr();
        else document.addEventListener('DOMContentLoaded', applyBodyThemeAttr, { once: true });
    } catch (error) {
        console.warn('Không thể đọc giao diện Dashboard đã lưu.', error);
    }

    // Early Zero-Flicker Brand, User & Sidebar Hydration (works on Cloudflare Pages AND local preview)
    try {
        if (window.location.protocol === 'file:') return;
        const path = String(window.location.pathname || '/').toLowerCase();
        if (/^\/(login|portfolio)(\.html)?$/i.test(path)) return;
        if (/^\/album\/[^/]+/i.test(path)) return;
        const params = new URLSearchParams(window.location.search || '');
        if ((path === '/' || /^\/index(\.html)?$/i.test(path)) && (params.has('a') || params.has('share') || params.has('s'))) return;

        const isAdminPage = /^\/admin(\.html|\/)?$/i.test(path);
        let studioName = '';
        let studioLogo = '';
        let accountName = '';
        let accountEmail = '';
        let accountLogo = '';
        let isViewingOther = false;
        let isSuperAdmin = false;
        let planLabel = '';
        let hasCloudCache = false;

        // 1. Prefer cloud session UI cache (Cloudflare Pages)
        try {
            const cached = JSON.parse(sessionStorage.getItem('pfSessionUiCache_v1') || 'null');
            if (cached && cached.id) {
                hasCloudCache = true;
                isSuperAdmin = cached.role === 'superadmin' || Number(cached.id) === 1;
                const activeSlug = !isAdminPage ? (sessionStorage.getItem('workspaceStudioSlug') || '') : '';
                const activeStudioName = !isAdminPage ? (sessionStorage.getItem('workspaceStudioName') || activeSlug) : '';
                isViewingOther = Boolean(isSuperAdmin && activeSlug && activeSlug !== 'admin');
                studioName = String((isViewingOther ? activeStudioName : cached.name) || 'PicflowPro').trim() || 'PicflowPro';
                studioLogo = String(cached.logo || '').trim();
                accountName = String((isViewingOther ? (cached.realAdminName || cached.name) : cached.name) || 'PicflowPro').trim() || 'PicflowPro';
                accountEmail = String((isViewingOther ? (cached.realAdminEmail || cached.email) : cached.email) || '').trim();
                accountLogo = String((isViewingOther ? (cached.realAdminLogo || cached.logo) : cached.logo) || '').trim();
                planLabel = cached.planId === 'trial' ? 'Dùng thử 14 ngày' : cached.planId === 'annual' ? 'Gói 1 năm' : '';
            }
        } catch {}

        // 2. Fallback to local preview mock state
        if (!hasCloudCache) {
            const sessionId = Number(localStorage.getItem('photoSelectStaticUserId') || 0);
            if (!sessionId || sessionId <= 0) return;

            const stateRaw = JSON.parse(localStorage.getItem('photoSelectLocalMockState_v2') || 'null');
            const users = Array.isArray(stateRaw?.users) ? stateRaw.users : [];
            const authUser = users.find(u => Number(u.id) === sessionId) || null;
            if (!authUser) return;

            let workspaceUser = authUser;
            isSuperAdmin = authUser.role === 'superadmin' || Number(authUser.id) === 1 || String(authUser.email || '').toLowerCase() === 'studio@gmail.com';
            if (!isAdminPage && isSuperAdmin) {
                const impId = Number(sessionStorage.getItem('photoSelectAdminViewStudioId') || 0);
                if (impId > 0 && impId !== Number(authUser.id)) {
                    const impStudio = users.find(u => Number(u.id) === impId);
                    if (impStudio) {
                        workspaceUser = impStudio;
                        isViewingOther = true;
                    }
                }
            }
            studioName = String(workspaceUser.name || 'PicflowPro').trim() || 'PicflowPro';
            studioLogo = String(workspaceUser.logo || workspaceUser.avatar || '').trim();
            accountName = String(authUser.name || 'PicflowPro').trim() || 'PicflowPro';
            accountEmail = String(authUser.email || '').trim();
            accountLogo = String(authUser.logo || authUser.avatar || '').trim();
            planLabel = workspaceUser.planId === 'trial' ? 'Dùng thử 14 ngày' : workspaceUser.planId === 'annual' ? 'Gói 1 năm' : '';
        }

        const applyEarlyDom = () => {
            try {
                // Remove blank auth-pending veil immediately on Home when session cache exists
                if (hasCloudCache && document.body?.classList.contains('studio-auth-pending')) {
                    document.body.classList.remove('studio-auth-pending');
                }

                const isSharedGuestLink = /[?&](share|a|s)=/.test(window.location.search) || /^\/album\/[^/]+/i.test(window.location.pathname || '') || Boolean(window.__SHARED_ALBUM_BOOTSTRAP__);
                const brandEl = document.querySelector('header .brand, header .header-left');
                if (!isSharedGuestLink && brandEl) {
                    const spanEl = brandEl.querySelector('span');
                    if (spanEl) {
                        spanEl.textContent = studioName;
                    } else {
                        const textNodes = Array.from(brandEl.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim());
                        if (textNodes.length) textNodes[textNodes.length - 1].textContent = `\n            ${studioName}\n        `;
                    }
                }
                const logoEl = document.querySelector('header .brand-logo, header .header-logo');
                if (!isSharedGuestLink && logoEl && studioLogo) {
                    logoEl.src = studioLogo;
                    logoEl.style.objectFit = 'cover';
                }

                const uName = document.getElementById('userNameText');
                const uEmail = document.getElementById('userEmailText');
                const uAvatar = document.getElementById('userAvatar');
                const gName = document.getElementById('greetingName');
                const gEmail = document.getElementById('greetingEmail');
                const gAvatar = document.getElementById('accountAvatar');
                const displayAccName = isViewingOther ? `${accountName} (Admin)` : accountName;
                if (uName) uName.textContent = displayAccName;
                if (uEmail && accountEmail) uEmail.textContent = accountEmail;
                if (gName) gName.textContent = displayAccName;
                if (gEmail && accountEmail) gEmail.textContent = accountEmail;
                const initial = accountName.charAt(0).toUpperCase() || 'P';
                [uAvatar, gAvatar].forEach(av => {
                    if (!av) return;
                    av.textContent = accountLogo ? '' : initial;
                    av.style.backgroundImage = accountLogo ? `url('${accountLogo}')` : '';
                    av.style.backgroundSize = accountLogo ? 'cover' : '';
                });

                // Show topbar controls on index.html immediately if hidden
                const userPanel = document.getElementById('userPanel');
                if (userPanel && userPanel.style.display === 'none') userPanel.style.display = 'inline-flex';
                const notifBtn = document.getElementById('notificationBtn');
                if (notifBtn && notifBtn.style.display === 'none') notifBtn.style.display = 'inline-flex';

                // Pre-inject Super Admin sidebar link before first paint so menu items NEVER jump
                const sidebarNav = document.querySelector('.sidebar-nav, .studio-sidebar-nav');
                if (sidebarNav && isSuperAdmin && !sidebarNav.querySelector('[data-admin-nav-link]')) {
                    const isHomeSidebar = sidebarNav.classList.contains('studio-sidebar-nav');
                    const adminLink = document.createElement('a');
                    adminLink.className = isHomeSidebar ? 'studio-sidebar-link pf-nav-item' : 'sidebar-link pf-nav-item';
                    adminLink.href = '/admin';
                    adminLink.setAttribute('data-admin-nav-link', '1');
                    if (isAdminPage) adminLink.setAttribute('aria-current', 'page');
                    const iconClass = isHomeSidebar ? 'studio-sidebar-icon pf-nav-icon' : 'sidebar-icon pf-nav-icon';
                    adminLink.innerHTML = `<span class="${iconClass}" aria-hidden="true">admin_panel_settings</span><span>Quản trị Studio (Admin)</span>`;
                    const divider = sidebarNav.querySelector('.sidebar-divider, .studio-sidebar-divider');
                    if (divider && divider.nextSibling) sidebarNav.insertBefore(adminLink, divider.nextSibling);
                    else sidebarNav.appendChild(adminLink);
                }

                const sbStrong = document.querySelector('.sidebar-account-copy strong, .studio-sidebar-account-copy strong');
                const sbSmall = document.querySelector('.sidebar-account-copy small, .studio-sidebar-account-copy small');
                const sbMark = document.querySelector('.sidebar-account-mark, .studio-sidebar-mark');
                if (sbStrong) sbStrong.textContent = studioName;
                if (sbSmall && planLabel) sbSmall.textContent = planLabel;
                if (sbMark) {
                    if (studioLogo) {
                        sbMark.innerHTML = `<img src="${studioLogo.replace(/"/g, '&quot;')}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block;">`;
                    } else {
                        sbMark.textContent = studioName.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'PF';
                    }
                }
            } finally {
                document.documentElement.classList.remove('pf-brand-loading');
                window.PicflowShell?.applyUnifiedShellClasses?.();
            }
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', applyEarlyDom, { once: true });
        } else {
            applyEarlyDom();
        }
    } catch {
        document.documentElement.classList.remove('pf-brand-loading');
    }
})();
