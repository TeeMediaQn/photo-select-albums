/**
 * TEEMEDIA Auth & RBAC Guard
 * Bảo vệ phía Frontend kết hợp với kiểm tra bắt buộc phía Backend.
 * Luôn ẩn nội dung trang cho tới khi Backend xác thực xong phiên & quyền truy cập.
 */
(function initAuthGuard(global) {
    const API = global.PhotoSelectAPI;
    let readyResolve;
    const readyPromise = new Promise(resolve => { readyResolve = resolve; });

    function routeUrl(relPath) {
        const prefix = API?.getAppBasePrefix ? API.getAppBasePrefix() : '';
        return `${prefix}${String(relPath || '').replace(/^\/+/, '')}`;
    }

    function renderBlockedScreen(title, message, actionHref, actionLabel) {
        document.body.classList.remove('auth-pending');
        document.body.innerHTML = `<main style="min-height:100vh;display:grid;place-items:center;padding:1.5rem;background:var(--bg,#111);color:var(--text,#f5f5f5);font-family:var(--font-sans,system-ui,sans-serif);">
            <section style="width:min(100%,480px);padding:2rem;border-radius:18px;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--surface,#1b1b1b);box-shadow:0 24px 50px rgba(0,0,0,.35);">
                <p style="margin:0 0 .45rem;font-size:.72rem;letter-spacing:.14em;text-transform:uppercase;color:var(--muted,#999);">TEEMEDIA Security Guard</p>
                <h1 style="margin:0 0 .65rem;font-size:1.35rem;">${title}</h1>
                <p style="margin:0 0 1.25rem;line-height:1.6;font-size:.9rem;color:var(--muted,#b3b3b3);">${message}</p>
                <div style="display:flex;gap:.6rem;flex-wrap:wrap;">
                    <a class="button button-primary" href="${actionHref}">${actionLabel}</a>
                    <a class="button" href="${routeUrl('portfolio')}">Xem Portfolio công khai</a>
                </div>
            </section>
        </main>`;
    }

    async function verifyAccess() {
        const body = document.body;
        const requiredRole = String(body?.dataset.authRole || 'any').toLowerCase(); // 'none' | 'any' | 'admin'
        const requiredPerm = String(body?.dataset.authPermission || '').trim();

        if (requiredRole === 'none') {
            body.classList.remove('auth-pending');
            readyResolve(null);
            return null;
        }

        try {
            const { ok, result } = await API.callJson({ action: 'session_state' });
            if (result?.backend_unavailable) {
                renderBlockedScreen(
                    'Yêu cầu máy chủ Backend',
                    'Trang web đang chạy ở chế độ xem tĩnh (GitHub Pages hoặc file cục bộ). Để đảm bảo bảo mật không dùng LocalStorage, chức năng đăng nhập & phân quyền chỉ hoạt động khi triển khai trên Hosting PHP/VPS hoặc chạy Local Server.',
                    routeUrl('portfolio'),
                    'Mở Portfolio công khai'
                );
                readyResolve(null);
                return null;
            }
            const user = ok && result?.user ? result.user : null;
            if (!user) {
                const target = encodeURIComponent(global.location.pathname + global.location.search);
                global.location.replace(`${routeUrl('login')}?to=${target}`);
                readyResolve(null);
                return null;
            }
            if (requiredRole === 'admin' && user.role !== 'admin') {
                global.location.replace(routeUrl('dashboard'));
                readyResolve(null);
                return null;
            }
            if (requiredPerm && user.role !== 'admin' && !user.permissions?.[requiredPerm]) {
                renderBlockedScreen(
                    '403 · Không đủ quyền truy cập',
                    'Tài khoản của bạn chưa được ADMIN cấp quyền thực hiện chức năng này.',
                    routeUrl(user.role === 'admin' ? 'admin' : 'dashboard'),
                    'Quay lại Bảng điều khiển'
                );
                readyResolve(null);
                return null;
            }

            global.__CURRENT_USER__ = user;
            body.classList.remove('auth-pending');
            const nav = document.querySelector('.sidebar-nav, .studio-sidebar-nav');
            if (nav && !nav.querySelector('[data-rbac-shortcut]')) {
                const a = document.createElement('a');
                const isLegacyStudioNav = nav.classList.contains('studio-sidebar-nav');
                a.className = isLegacyStudioNav ? 'studio-sidebar-link' : 'sidebar-link';
                a.setAttribute('data-rbac-shortcut', '1');
                a.href = routeUrl(user.role === 'admin' ? 'admin' : 'dashboard');
                a.innerHTML = `<span class="${isLegacyStudioNav ? 'studio-sidebar-icon' : 'sidebar-icon'}" aria-hidden="true">admin_panel_settings</span><span>${user.role === 'admin' ? 'Quản trị ADMIN' : 'Dashboard cá nhân'}</span>`;
                nav.prepend(a);
            }
            document.dispatchEvent(new CustomEvent('teemedia:auth-ready', { detail: { user } }));
            readyResolve(user);
            return user;
        } catch (err) {
            renderBlockedScreen(
                'Lỗi xác thực phiên',
                err?.message || 'Không thể kết nối máy chủ xác thực.',
                routeUrl('login'),
                'Đi tới trang đăng nhập'
            );
            readyResolve(null);
            return null;
        }
    }

    async function logout() {
        try {
            await API.callJson({ action: 'logout' });
        } catch {}
        global.location.replace(routeUrl('login'));
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', verifyAccess, { once: true });
    } else {
        verifyAccess();
    }

    global.PhotoSelectAuth = {
        ready: () => readyPromise,
        routeUrl,
        logout,
        hasPerm: (perm) => {
            const u = global.__CURRENT_USER__;
            if (!u) return false;
            return u.role === 'admin' || Boolean(u.permissions?.[perm]);
        }
    };
})(window);
