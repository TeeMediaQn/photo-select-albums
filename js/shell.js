/**
 * PicflowPro Unified Workspace Shell (Top Menu + Left Sidebar)
 * Ensures pixel-identical navigation, brand, notification bell, and account controls
 * across all Studio & Super Admin workspace pages.
 */
(function initPicflowUnifiedShell(global) {
    function isCustomerOrPublicMode() {
        const path = String(global.location.pathname || '/');
        if (/\/(login|portfolio)(\.html)?$/i.test(path)) return true;
        const params = new URLSearchParams(global.location.search || '');
        if (params.has('share') || params.has('a') || params.has('s') || params.has('folder')) return true;
        if (document.body?.classList.contains('customer-view')) return true;
        return false;
    }

    if (!isCustomerOrPublicMode()) {
        document.documentElement.classList.add('pf-brand-loading');
        global.setTimeout(() => document.documentElement.classList.remove('pf-brand-loading'), 2500);
    }

    function detectPageKey() {
        const path = String(global.location.pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
        if (path === '/' || path === '/index' || path === '/index.html') return 'home';
        if (path.endsWith('/admin') || path.endsWith('/admin.html')) return 'admin';
        if (path.endsWith('/studio-contracts') || path.endsWith('/studio-contracts.html')) return 'contracts';
        if (path.endsWith('/studio-invoices') || path.endsWith('/studio-invoices.html')) return 'invoices';
        if (path.endsWith('/studio-photographers') || path.endsWith('/studio-photographers.html')) return 'photographers';
        if (path.endsWith('/studio-customers') || path.endsWith('/studio-customers.html')) return 'customers';
        if (path.endsWith('/studio-reports') || path.endsWith('/studio-reports.html')) return 'reports';
        return 'albums';
    }

    function applyUnifiedShellClasses() {
        if (isCustomerOrPublicMode() || !document.body) return;
        const pageKey = detectPageKey();
        document.body.classList.add('pf-has-shell');

        const headerEl = document.querySelector('body > header');
        if (headerEl) {
            headerEl.classList.add('pf-topbar');
            const brandEl = headerEl.querySelector('.brand, .header-left');
            if (brandEl) brandEl.classList.add('pf-brand');
            const brandLogoEl = headerEl.querySelector('.brand-logo, .header-logo');
            if (brandLogoEl) brandLogoEl.classList.add('pf-brand-logo');
            const actionsEl = headerEl.querySelector('.header-actions, .topbar-right, .header-right');
            if (actionsEl) actionsEl.classList.add('pf-topbar-actions');
            const notifBtn = headerEl.querySelector('#dashboardNotificationButton, #notificationBtn');
            if (notifBtn) notifBtn.classList.add('pf-notif-btn');
            const userPanelEl = headerEl.querySelector('#userPanel');
            if (userPanelEl) userPanelEl.classList.add('pf-user-panel');
        }

        const shellGrid = document.querySelector('.studio-setup-shell, .dashboard-shell');
        if (shellGrid) shellGrid.classList.add('pf-shell-grid');

        const sidebarEl = document.querySelector('aside.studio-setup-sidebar, aside.dashboard-sidebar');
        if (sidebarEl) {
            sidebarEl.classList.add('pf-sidebar');

            const captionEl = sidebarEl.querySelector('.studio-sidebar-caption, .sidebar-caption');
            if (captionEl) captionEl.classList.add('pf-sidebar-caption');

            const navEl = sidebarEl.querySelector('.studio-sidebar-nav, .sidebar-nav');
            if (navEl) {
                navEl.classList.add('pf-sidebar-nav');
                navEl.querySelectorAll('.studio-sidebar-divider, .sidebar-divider').forEach(div => {
                    div.classList.add('pf-sidebar-divider');
                });
                navEl.querySelectorAll('a, button').forEach(item => {
                    item.classList.add('pf-nav-item');
                    const icon = item.querySelector('.studio-sidebar-icon, .sidebar-icon');
                    if (icon) icon.classList.add('pf-nav-icon');
                });

                // Normalize active state cleanly from URL pageKey
                const mapHrefToKey = (href = '') => {
                    const clean = String(href).toLowerCase();
                    if (clean === './' || clean === '/' || clean === 'index' || clean === 'index.html') return 'home';
                    if (clean.includes('admin')) return 'admin';
                    if (clean.includes('contracts')) return 'contracts';
                    if (clean.includes('invoices')) return 'invoices';
                    if (clean.includes('photographers')) return 'photographers';
                    if (clean.includes('customers')) return 'customers';
                    if (clean.includes('reports')) return 'reports';
                    if (clean.includes('albums')) return 'albums';
                    return '';
                };
                navEl.querySelectorAll('.pf-nav-item').forEach(item => {
                    const itemKey = mapHrefToKey(item.getAttribute('href') || '');
                    if (!itemKey) return;
                    if (itemKey === pageKey) {
                        item.setAttribute('aria-current', 'page');
                        item.classList.add('is-active');
                    } else {
                        item.removeAttribute('aria-current');
                        item.classList.remove('is-active');
                    }
                });
            }

            const accountCard = sidebarEl.querySelector('.studio-sidebar-account, .sidebar-account');
            if (accountCard) {
                accountCard.classList.add('pf-sidebar-card');
                const mark = accountCard.querySelector('.studio-sidebar-mark, .sidebar-account-mark');
                if (mark) mark.classList.add('pf-sidebar-mark');
                const copy = accountCard.querySelector('.studio-sidebar-account-copy, .sidebar-account-copy');
                if (copy) copy.classList.add('pf-sidebar-card-copy');
            }
        }
    }

    function bindOverlayDismissal() {
        const dismissHandlers = new Map();

        function addCloseButton(overlayId, panelSelector, dismiss, inline = false) {
            const overlay = document.getElementById(overlayId);
            const panel = panelSelector ? overlay?.querySelector(panelSelector) : overlay;
            if (!panel) return;

            const button = document.createElement('button');
            button.type = 'button';
            button.className = inline ? 'pf-overlay-close pf-overlay-close-inline' : 'pf-overlay-close';
            button.setAttribute('aria-label', 'Đóng');
            button.textContent = '×';
            button.addEventListener('click', dismiss);
            panel.prepend(button);
            if (!inline) panel.classList.add('pf-overlay-close-panel');
            dismissHandlers.set(overlay, dismiss);
        }

        const closeUsing = id => () => document.getElementById(id)?.click();
        const quickFilter = document.getElementById('quickFilterCancel');
        if (quickFilter) addCloseButton('quickFilterModal', '.quick-filter-content', closeUsing('quickFilterCancel'));
        const dashboardQuickFilterClose = document.getElementById('quickFilterClose');
        if (dashboardQuickFilterClose) {
            dashboardQuickFilterClose.textContent = '×';
            dashboardQuickFilterClose.setAttribute('aria-label', 'Đóng bộ lọc ảnh');
        }
        addCloseButton('viewerExportModal', '.viewer-export-dialog', closeUsing('viewerExportCancel'));
        addCloseButton('exportDialog', '.export-panel', closeUsing('exportDialog'));

        const driveUpload = document.getElementById('driveUploadModal');
        if (driveUpload) {
            const closeDriveUpload = () => driveUpload.classList.remove('active');
            addCloseButton('driveUploadModal', '.drive-upload-content', closeDriveUpload);
            document.getElementById('driveUploadCancel')?.addEventListener('click', closeDriveUpload);
            driveUpload.addEventListener('click', event => {
                if (event.target === driveUpload) closeDriveUpload();
            });
        }

        const notices = document.getElementById('dashboardNotificationMenu');
        if (notices) {
            addCloseButton('dashboardNotificationMenu', null, () => {
                const trigger = document.getElementById('dashboardNotificationButton');
                notices.classList.remove('is-open');
                trigger?.setAttribute('aria-expanded', 'false');
                trigger?.focus();
            }, true);
        }

        const closeChat = closeUsing('adminChatToggle');
        addCloseButton('adminChat', '.admin-chat-panel', closeChat, true);

        if (dismissHandlers.size) {
            const style = document.createElement('style');
            style.textContent = `
                .pf-overlay-close-panel { position: relative; }
                .pf-overlay-close-panel > :is(h2, h3) { padding-inline-end: 2.65rem; }
                .pf-overlay-close { position: absolute; inset-block-start: .55rem; inset-inline-end: .55rem; z-index: 5;
                    display: inline-grid; place-items: center; width: 40px; height: 40px; padding: 0;
                    border: 1px solid var(--border, #d1d5db); border-radius: 50%; background: var(--surface, #fff);
                    color: var(--text, #171717); font: 700 1.35rem/1 system-ui, sans-serif; cursor: pointer; }
                .pf-overlay-close:hover { filter: brightness(.93); }
                .pf-overlay-close:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
                .pf-overlay-close-inline { position: static; float: inline-end; width: 32px; height: 32px; }
            `;
            document.head.appendChild(style);
        }

        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;

            let topOverlay = null;
            let topLayer = -Infinity;
            const opened = document.querySelectorAll('[role="dialog"].is-open, .modal.active, #lightbox.active, #exportDialog.is-open');
            for (const overlay of opened) {
                if (!overlay.getClientRects().length) continue;
                const layer = Number(global.getComputedStyle(overlay).zIndex) || 0;
                if (layer >= topLayer) {
                    topOverlay = overlay;
                    topLayer = layer;
                }
            }

            topOverlay ??= document.querySelector('#adminChat.open');
            if (!topOverlay) return;
            const dismiss = dismissHandlers.get(topOverlay);
            const closeButton = topOverlay.querySelector('button[aria-label^="Đóng"], #quickFilterClose, #viewerExportCancel');
            if (!dismiss && !closeButton) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (dismiss) dismiss();
            else closeButton.click();
        }, true);
    }

    function initializeShell() {
        applyUnifiedShellClasses();
        bindOverlayDismissal();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initializeShell);
    } else {
        initializeShell();
    }

    global.PicflowShell = { applyUnifiedShellClasses };
})(window);
