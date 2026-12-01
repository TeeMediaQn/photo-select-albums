/**
 * PicflowPro Unified Workspace Shell (Top Menu + Left Sidebar)
 * Ensures pixel-identical navigation, brand, notification bell, and account controls
 * across all Studio & Super Admin workspace pages.
 */
(function initPicflowUnifiedShell(global) {
    function isCustomerOrPublicMode() {
        if (global.location.protocol !== 'file:') {
            const path = String(global.location.pathname || '/').toLowerCase();
            if (/^\/(login|portfolio)(\.html)?$/i.test(path)) return true;
        }
        const params = new URLSearchParams(global.location.search || '');
        if (params.has('share') || params.has('a') || params.has('s') || params.has('folder')) return true;
        if (document.body?.classList.contains('customer-view')) return true;
        return false;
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

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyUnifiedShellClasses);
    } else {
        applyUnifiedShellClasses();
    }

    global.PicflowShell = { applyUnifiedShellClasses };
})(window);
