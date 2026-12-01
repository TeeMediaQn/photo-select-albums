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

    // Early Zero-Flicker Brand Hydration (single-pass on DOMContentLoaded, NO MutationObserver)
    try {
        if (window.location.protocol === 'file:') return;
        const path = String(window.location.pathname || '/').toLowerCase();
        if (/^\/(login|portfolio)(\.html)?$/i.test(path)) return;
        const params = new URLSearchParams(window.location.search || '');
        if ((path === '/' || /^\/index(\.html)?$/i.test(path)) && (params.has('a') || params.has('share') || params.has('s'))) return;

        const sessionId = Number(localStorage.getItem('photoSelectStaticUserId') || 0);
        if (!sessionId || sessionId <= 0) return;

        const isAdminPage = /^\/admin(\.html|\/)?$/i.test(path);
        const stateRaw = JSON.parse(localStorage.getItem('photoSelectLocalMockState_v2') || 'null');
        const users = Array.isArray(stateRaw?.users) ? stateRaw.users : [];
        const authUser = users.find(u => Number(u.id) === sessionId) || null;
        if (!authUser) return;

        let workspaceUser = authUser;
        let isViewingOther = false;
        if (!isAdminPage && (Number(authUser.id) === 1 || String(authUser.email || '').toLowerCase() === 'studio@gmail.com')) {
            const impId = Number(sessionStorage.getItem('photoSelectAdminViewStudioId') || 0);
            if (impId > 0 && impId !== Number(authUser.id)) {
                const impStudio = users.find(u => Number(u.id) === impId);
                if (impStudio) {
                    workspaceUser = impStudio;
                    isViewingOther = true;
                }
            }
        }

        const studioName = String(workspaceUser.name || 'PicflowPro').trim() || 'PicflowPro';
        const studioLogo = String(workspaceUser.logo || workspaceUser.avatar || '').trim();
        const accountName = String(authUser.name || 'PicflowPro').trim() || 'PicflowPro';
        const accountEmail = String(authUser.email || '').trim();
        const accountLogo = String(authUser.logo || authUser.avatar || '').trim();

        const hideStyle = document.createElement('style');
        hideStyle.id = 'picflowBootHideStyle';
        hideStyle.textContent = 'header .brand, header .header-left, #userPanel, .sidebar-account, .studio-sidebar-account { opacity: 0 !important; }';
        document.head.appendChild(hideStyle);

        const reveal = () => {
            document.getElementById('picflowBootHideStyle')?.remove();
        };

        const applyEarlyDom = () => {
            try {
                const brandEl = document.querySelector('header .brand, header .header-left');
                if (brandEl) {
                    const spanEl = brandEl.querySelector('span');
                    if (spanEl) {
                        spanEl.textContent = studioName;
                    } else {
                        const textNodes = Array.from(brandEl.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim());
                        if (textNodes.length) textNodes[textNodes.length - 1].textContent = `\n            ${studioName}\n        `;
                    }
                }
                const logoEl = document.querySelector('header .brand-logo, header .header-logo');
                if (logoEl && studioLogo) {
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

                const sbStrong = document.querySelector('.sidebar-account-copy strong, .studio-sidebar-account-copy strong');
                const sbMark = document.querySelector('.sidebar-account-mark, .studio-sidebar-mark');
                if (sbStrong) sbStrong.textContent = studioName;
                if (sbMark) {
                    if (studioLogo) {
                        sbMark.innerHTML = `<img src="${studioLogo.replace(/"/g, '&quot;')}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block;">`;
                    } else {
                        sbMark.textContent = studioName.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'PF';
                    }
                }
            } finally {
                window.PicflowShell?.applyUnifiedShellClasses?.();
                reveal();
            }
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', applyEarlyDom, { once: true });
        } else {
            applyEarlyDom();
        }
        window.setTimeout(reveal, 250);
    } catch {
        document.getElementById('picflowBootHideStyle')?.remove();
    }
})();
