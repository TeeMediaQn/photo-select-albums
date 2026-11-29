/**
 * TEEMEDIA Studio Shell
 * Tạo Sidebar quản trị, Topbar, Badge vai trò và điều hướng thống nhất cho Admin & User.
 */
(function initStudioShell(global) {
    const Auth = global.PhotoSelectAuth;
    const Theme = global.PhotoSelectTheme;

    const PERM_LABELS = {
        view_album: 'Xem album',
        create_album: 'Tạo album',
        edit_album: 'Chỉnh sửa album',
        delete_album: 'Xóa album',
        upload_photo: 'Tải ảnh lên',
        download_photo: 'Tải ảnh xuống',
        manage_customers: 'Quản lý khách hàng'
    };

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, ch => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[ch]));
    }

    function formatDateTime(value) {
        if (!value) return 'Chưa có';
        const raw = String(value);
        const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
        const d = new Date(normalized);
        if (Number.isNaN(d.getTime())) return raw;
        return new Intl.DateTimeFormat('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        }).format(d);
    }

    function buildNavItems(user, activeKey) {
        const isAdmin = user?.role === 'admin';
        const items = [];
        if (isAdmin) {
            items.push({ section: 'Quản trị hệ thống' });
            items.push({ key: 'admin', label: 'Dashboard Admin', icon: 'space_dashboard', href: Auth.routeUrl('admin') });
            items.push({ key: 'admin-users', label: 'Quản lý tài khoản', icon: 'manage_accounts', href: Auth.routeUrl('admin/users') });
            items.push({ key: 'admin-permissions', label: 'Phân quyền', icon: 'admin_panel_settings', href: Auth.routeUrl('admin/permissions') });
            items.push({ key: 'admin-albums', label: 'Quản lý album', icon: 'photo_library', href: Auth.routeUrl('admin/albums') });
            items.push({ section: 'Studio & Portfolio' });
            items.push({ key: 'home', label: 'Setup Portfolio', icon: 'auto_awesome_mosaic', href: Auth.routeUrl('') });
            items.push({ key: 'customers', label: 'Khách hàng', icon: 'group', href: Auth.routeUrl('studio-customers') });
            items.push({ key: 'contracts', label: 'Hợp đồng', icon: 'description', href: Auth.routeUrl('studio-contracts') });
            items.push({ key: 'invoices', label: 'Hóa đơn in ảnh', icon: 'receipt_long', href: Auth.routeUrl('studio-invoices') });
            items.push({ key: 'photographers', label: 'Quản lý thợ', icon: 'badge', href: Auth.routeUrl('studio-photographers') });
            items.push({ key: 'reports', label: 'Báo cáo', icon: 'insights', href: Auth.routeUrl('studio-reports') });
        } else {
            items.push({ section: 'Không gian cá nhân' });
            items.push({ key: 'dashboard', label: 'Dashboard', icon: 'space_dashboard', href: Auth.routeUrl('dashboard') });
            items.push({ key: 'my-albums', label: 'Album của tôi', icon: 'photo_library', href: Auth.routeUrl('my-albums') });
            if (Auth.hasPerm('manage_customers')) {
                items.push({ key: 'customers', label: 'Khách hàng', icon: 'group', href: Auth.routeUrl('studio-customers') });
            }
        }
        items.push({ section: 'Tài khoản' });
        items.push({ key: 'profile', label: 'Thông tin cá nhân', icon: 'person', href: Auth.routeUrl('profile') });
        items.push({ key: 'portfolio', label: 'Portfolio công khai', icon: 'public', href: Auth.routeUrl('portfolio'), target: '_blank' });

        return items.map(item => {
            if (item.section) {
                return `<p class="rbac-nav-section">${escapeHtml(item.section)}</p>`;
            }
            const current = item.key === activeKey ? ' aria-current="page"' : '';
            const extra = item.target ? ` target="${item.target}" rel="noopener"` : '';
            return `<a class="rbac-nav-link" href="${escapeHtml(item.href)}"${current}${extra}>
                <span class="rbac-nav-icon" aria-hidden="true">${item.icon}</span>
                <span>${escapeHtml(item.label)}</span>
            </a>`;
        }).join('');
    }

    function renderShell(user, { activeKey, pageTitle }) {
        const root = document.getElementById('appShellRoot');
        if (!root) return null;
        const pageContentHtml = root.innerHTML;
        const initials = String(user?.name || 'U').trim().charAt(0).toUpperCase() || 'U';
        const roleText = user?.role === 'admin' ? 'ADMIN' : 'USER';

        root.outerHTML = `<div class="studio-rbac-layout">
            <div class="rbac-sidebar-overlay" id="rbacSidebarOverlay"></div>
            <aside class="rbac-sidebar" id="rbacSidebar" aria-label="Điều hướng chính">
                <a class="rbac-brand" href="${Auth.routeUrl(user?.role === 'admin' ? 'admin' : 'dashboard')}">
                    <img src="${Auth.routeUrl('photowedding/logo/teemedia-monogram.svg')}" alt="">
                    <span class="rbac-brand-title">
                        <strong>TEEMEDIA</strong>
                        <small>${roleText} Workspace</small>
                    </span>
                </a>
                <nav class="rbac-nav">${buildNavItems(user, activeKey)}</nav>
                <div class="rbac-sidebar-footer">
                    <button class="rbac-nav-link" id="rbacThemeToggleBtn" type="button">
                        <span class="rbac-nav-icon" aria-hidden="true">contrast</span>
                        <span>Đổi giao diện Sáng / Tối</span>
                    </button>
                    <button class="rbac-nav-link" id="rbacLogoutBtn" type="button">
                        <span class="rbac-nav-icon" aria-hidden="true">logout</span>
                        <span>Đăng xuất</span>
                    </button>
                </div>
            </aside>
            <div class="rbac-main">
                <header class="rbac-topbar">
                    <div class="rbac-topbar-left">
                        <button class="rbac-menu-toggle" id="rbacMenuToggleBtn" type="button" aria-label="Mở menu">
                            <span class="rbac-nav-icon" aria-hidden="true">menu</span>
                        </button>
                        <strong class="rbac-topbar-title">${escapeHtml(pageTitle || 'TEEMEDIA Studio')}</strong>
                    </div>
                    <div class="rbac-topbar-right">
                        <span class="rbac-badge ${user?.role === 'admin' ? 'badge-admin' : 'badge-user'}">${roleText}</span>
                        <div class="rbac-user-chip">
                            <span class="rbac-user-avatar">${escapeHtml(initials)}</span>
                            <span><strong>${escapeHtml(user?.name || 'Người dùng')}</strong></span>
                        </div>
                    </div>
                </header>
                <main class="rbac-content" id="rbacPageContent">${pageContentHtml}</main>
            </div>
        </div>`;

        const sidebar = document.getElementById('rbacSidebar');
        const overlay = document.getElementById('rbacSidebarOverlay');
        const closeMenu = () => {
            sidebar?.classList.remove('is-open');
            overlay?.classList.remove('is-open');
        };
        document.getElementById('rbacMenuToggleBtn')?.addEventListener('click', () => {
            sidebar?.classList.toggle('is-open');
            overlay?.classList.toggle('is-open');
        });
        overlay?.addEventListener('click', closeMenu);
        document.getElementById('rbacLogoutBtn')?.addEventListener('click', () => Auth.logout());
        document.getElementById('rbacThemeToggleBtn')?.addEventListener('click', () => {
            if (!Theme?.setDashboardTheme) return;
            const current = document.documentElement.dataset.dashboardTheme === 'dark' ? 'dark' : 'sage';
            Theme.setDashboardTheme(current === 'dark' ? 'sage' : 'dark');
        });
        return document.getElementById('rbacPageContent');
    }

    function showBanner(elId, message, type = 'success') {
        const el = document.getElementById(elId);
        if (!el) return;
        if (!message) {
            el.className = 'rbac-alert';
            el.textContent = '';
            return;
        }
        el.textContent = message;
        el.className = `rbac-alert is-visible is-${type}`;
    }

    global.PhotoSelectShell = {
        PERM_LABELS,
        escapeHtml,
        formatDateTime,
        renderShell,
        showBanner
    };
})(window);
