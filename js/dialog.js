/**
 * Quản lý hồ sơ người dùng và hộp thoại Cài đặt (giao diện, tài khoản, bảo mật).
 */
(function initDialogModule(global) {
    const { state } = global.PhotoSelectApp;
    const API = global.PhotoSelectAPI;
    const Theme = global.PhotoSelectTheme;

    function updateDashboardUser(user) {
        const isImpersonating = Boolean(user?.isSuperAdminViewing);
        let name = String((isImpersonating ? user?.realAdminName : user?.name) || 'PicflowPro').trim();
        if (!name || /teemedia/i.test(name)) name = 'PicflowPro';
        const email = String((isImpersonating ? user?.realAdminEmail : user?.email) || '').trim();
        const avatarUrl = String((isImpersonating ? user?.realAdminLogo : (user?.logo || user?.avatar)) || '').trim();
        const initials = name === 'PicflowPro' ? 'P' : (name.charAt(0).toUpperCase() || 'P');
        const userEl = document.getElementById('userNameText');
        if (userEl) userEl.textContent = isImpersonating ? `${name} (Admin)` : name;
        const emailEl = document.getElementById('userEmailText');
        if (emailEl) emailEl.textContent = email || 'Tài khoản PicflowPro';
        const greetName = document.getElementById('greetingName');
        if (greetName) greetName.textContent = isImpersonating ? `${name} (Admin)` : name;
        const greetEmail = document.getElementById('greetingEmail');
        if (greetEmail) greetEmail.textContent = email || 'Tài khoản PicflowPro';
        ['userAvatar', 'accountAvatar'].forEach(id => {
            const avatar = document.getElementById(id);
            if (avatar) {
                avatar.textContent = avatarUrl ? '' : initials;
                avatar.style.backgroundImage = avatarUrl ? `url('${avatarUrl}')` : '';
                avatar.style.backgroundSize = avatarUrl ? 'cover' : '';
            }
        });
        API?.syncStudioWorkspaceUI?.(user);
        ensureUnifiedAccountMenuAndDialog();
        const accountList = document.querySelector('#accountMenu .account-menu-list');
        if (accountList) {
            const existingReturnBtn = document.getElementById('accountReturnAdminBtn');
            if (isImpersonating && !existingReturnBtn) {
                const retBtn = document.createElement('button');
                retBtn.id = 'accountReturnAdminBtn';
                retBtn.type = 'button';
                retBtn.className = 'account-menu-item';
                retBtn.setAttribute('role', 'menuitem');
                retBtn.style.cssText = 'color:#9a6b2f;background:rgba(185,165,138,.16);margin-bottom:.25rem;font-weight:700;';
                retBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>Quay lại trang Admin`;
                retBtn.addEventListener('click', () => {
                    API?.clearStudioImpersonation?.();
                    sessionStorage.removeItem('photoSelectAdminViewStudioId');
                    sessionStorage.removeItem('workspaceStudioSlug');
                    sessionStorage.removeItem('workspaceStudioName');
                    global.location.href = global.location.protocol === 'file:' ? 'admin.html' : '/admin';
                });
                accountList.prepend(retBtn);
            } else if (!isImpersonating && existingReturnBtn) {
                existingReturnBtn.remove();
            }
        }
        global.PhotoSelectNotifications?.loadDashboardNotifications?.();
    }

    function ensureUnifiedAccountMenuAndDialog() {
        const accountMenu = document.getElementById('accountMenu');
        if (accountMenu && !accountMenu.querySelector('.account-menu-list')) {
            const list = document.createElement('div');
            list.className = 'account-menu-list';
            list.innerHTML = `
                <button class="account-menu-item" type="button" data-dashboard-dialog="profile" role="menuitem">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                    Thông tin cá nhân
                </button>
                <button class="account-menu-item" type="button" data-dashboard-dialog="account" role="menuitem">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v3"/><path d="M12 18v3"/><path d="M3 12h3"/><path d="M18 12h3"/><circle cx="12" cy="12" r="3.5"/><rect x="4" y="4" width="16" height="16" rx="4"/></svg>
                    Tài khoản
                </button>
                <button class="account-menu-item" type="button" data-dashboard-dialog="settings" role="menuitem">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.56V20a2 2 0 0 1-4 0v-.09A1.7 1.7 0 0 0 9.8 18.3a1.7 1.7 0 0 0-1.87.34l-.06.06A2 2 0 1 1 5.04 15.7l.06-.06A1.7 1.7 0 0 0 6 13.8a1.7 1.7 0 0 0-1.56-1H4.35a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 6 7.2a1.7 1.7 0 0 0-.34-1.87l-.06-.06A2 2 0 1 1 8.43 2.44l.06.06A1.7 1.7 0 0 0 10.36 3a1.7 1.7 0 0 0 1-1.56V1.35a2 2 0 0 1 4 0v.09A1.7 1.7 0 0 0 15.2 3a1.7 1.7 0 0 0 1.87-.34l.06-.06A2 2 0 1 1 19.96 8.3l-.06.06A1.7 1.7 0 0 0 18.6 10.2a1.7 1.7 0 0 0 1.56 1h.09a2 2 0 0 1 0 4h-.09A1.7 1.7 0 0 0 18.6 16.8Z"/></svg>
                    Cài đặt
                </button>
                <button class="account-menu-item" type="button" data-dashboard-dialog="security" role="menuitem">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10a5 5 0 0 0-9-3.5A5 5 0 0 0 4 12c0 6 8 10 8 10Z"/><path d="M9.09 9.09a3 3 0 0 1 5.82 1.82A3 3 0 0 1 12 15a3 3 0 0 1-2.91-4.09Z"/></svg>
                    Bảo mật
                </button>
                <button class="account-menu-item" type="button" data-dashboard-dialog="activity" role="menuitem">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h3l2-6 4 12 2-6h7"/><path d="M6 19h12"/></svg>
                    Lịch sử hoạt động
                </button>
            `;
            const footer = accountMenu.querySelector('.account-footer');
            if (footer) accountMenu.insertBefore(list, footer);
            else accountMenu.appendChild(list);
        }

        let dialogEl = document.getElementById('dashboardDialog');
        if (!dialogEl && accountMenu) {
            dialogEl = document.createElement('div');
            dialogEl.className = 'dashboard-dialog';
            dialogEl.id = 'dashboardDialog';
            dialogEl.setAttribute('role', 'dialog');
            dialogEl.setAttribute('aria-modal', 'true');
            dialogEl.setAttribute('aria-labelledby', 'dashboardDialogTitle');
            dialogEl.innerHTML = `
                <section class="dashboard-dialog-content">
                    <button class="button dashboard-dialog-close" id="dashboardDialogClose" type="button" aria-label="Đóng">×</button>
                    <h2 id="dashboardDialogTitle">Cài đặt</h2>
                    <div id="dashboardDialogBody"></div>
                </section>
            `;
            document.body.appendChild(dialogEl);
        }

        if (dialogEl && dialogEl.dataset.dialogBound !== '1') {
            dialogEl.dataset.dialogBound = '1';
            document.addEventListener('click', event => {
                const trigger = event.target.closest('[data-dashboard-dialog]');
                if (trigger) {
                    event.stopPropagation();
                    openDashboardDialog(trigger.dataset.dashboardDialog);
                }
            });
            document.getElementById('dashboardDialogClose')?.addEventListener('click', () => {
                dialogEl.classList.remove('is-open');
            });
            dialogEl.addEventListener('click', event => {
                if (event.target === dialogEl) dialogEl.classList.remove('is-open');
            });
            const dialogBody = document.getElementById('dashboardDialogBody');
            dialogBody?.addEventListener('click', event => {
                const sectionButton = event.target.closest('[data-dashboard-setting-section]');
                if (sectionButton) {
                    renderDashboardSettingsSection(sectionButton.dataset.dashboardSettingSection);
                    return;
                }
                const themeButton = event.target.closest('[data-dashboard-theme-option]');
                if (themeButton) Theme?.setDashboardTheme?.(themeButton.dataset.dashboardThemeOption);
            });
            dialogBody?.addEventListener('submit', handlePasswordSubmit);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ensureUnifiedAccountMenuAndDialog);
    } else {
        ensureUnifiedAccountMenuAndDialog();
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = String(text ?? '');
        return div.innerHTML;
    }

    function buildProfileFormHtml(user) {
        const currentLogo = String(user.logo || user.avatar || '').trim();
        const previewSrc = currentLogo || 'photowedding/logo/picflowpro-monogram.svg';
        return `<form class="dashboard-password-form" id="dashboardProfileForm">
            <div style="display:flex;align-items:center;gap:1rem;padding:.85rem;border:1px solid var(--border);border-radius:14px;background:var(--surface-soft);flex-wrap:wrap;">
                <img id="dashProfileLogoPreview" src="${escapeHtml(previewSrc)}" alt="Logo Studio" style="width:64px;height:64px;border-radius:14px;object-fit:${currentLogo ? 'cover' : 'contain'};background:#141417;border:1px solid var(--border-strong);flex:0 0 64px;">
                <div style="flex:1 1 180px;display:grid;gap:.45rem;">
                    <strong style="font-size:.86rem;color:var(--text);">Logo thương hiệu Studio</strong>
                    <div style="display:flex;gap:.45rem;flex-wrap:wrap;">
                        <button type="button" class="button" id="dashProfileLogoBtn">Tải Logo lên</button>
                        <button type="button" class="button" id="dashProfileLogoResetBtn">Dùng mặc định</button>
                    </div>
                    <input type="file" id="dashProfileLogoInput" accept="image/*" hidden>
                    <input type="hidden" name="logo" id="dashProfileLogoValue" value="${escapeHtml(currentLogo)}">
                    <small style="color:var(--muted);font-size:.72rem;">Khuyên dùng ảnh vuông PNG/SVG. Tự động đồng bộ lên đầu trang và Portfolio.</small>
                </div>
            </div>
            <label>Tên Studio hiển thị *
                <input name="name" type="text" required maxlength="80" value="${escapeHtml(user.name || '')}" placeholder="VD: Minh Anh Wedding Studio">
            </label>
            <label>Số điện thoại liên hệ
                <input name="phone" type="tel" maxlength="30" value="${escapeHtml(user.phone || '')}" placeholder="0901 234 567">
            </label>
            <dl class="dashboard-profile-list" style="margin:.25rem 0;">
                <div><dt>Email đăng nhập</dt><dd>${escapeHtml(user.email || 'Chưa cập nhật')}</dd></div>
                <div><dt>Trạng thái</dt><dd>${escapeHtml(user.status === 'active' ? 'Đang hoạt động' : (user.status || 'Đang hoạt động'))}</dd></div>
            </dl>
            <button class="button button-primary dashboard-password-submit" type="submit">Lưu thương hiệu &amp; Thông tin</button>
            <p class="dashboard-password-status" id="dashboardProfileStatus" role="status" aria-live="polite"></p>
        </form>`;
    }

    function bindProfileBrandingControls() {
        const btn = document.getElementById('dashProfileLogoBtn');
        const resetBtn = document.getElementById('dashProfileLogoResetBtn');
        const fileInput = document.getElementById('dashProfileLogoInput');
        const hiddenVal = document.getElementById('dashProfileLogoValue');
        const preview = document.getElementById('dashProfileLogoPreview');
        const status = document.getElementById('dashboardProfileStatus');
        if (!fileInput || !hiddenVal || !preview) return;

        btn?.addEventListener('click', () => fileInput.click());
        resetBtn?.addEventListener('click', () => {
            hiddenVal.value = '';
            preview.src = 'photowedding/logo/picflowpro-monogram.svg';
            preview.style.objectFit = 'contain';
            if (status) {
                status.textContent = 'Đã chọn logo mặc định. Bấm "Lưu thương hiệu & Thông tin" để áp dụng.';
                status.className = 'dashboard-password-status';
            }
        });
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files?.[0];
            if (!file) return;
            try {
                const compressed = API.compressLogoFile
                    ? await API.compressLogoFile(file, 256)
                    : await new Promise((res, rej) => {
                        const r = new FileReader();
                        r.onload = () => res(String(r.result || ''));
                        r.onerror = () => rej(new Error('Không thể đọc ảnh.'));
                        r.readAsDataURL(file);
                    });
                hiddenVal.value = compressed;
                preview.src = compressed;
                preview.style.objectFit = 'cover';
                if (status) {
                    status.textContent = 'Đã tải ảnh logo xem trước. Bấm "Lưu thương hiệu & Thông tin" để lưu.';
                    status.className = 'dashboard-password-status';
                }
            } catch (err) {
                if (status) {
                    status.textContent = err?.message || 'Không thể xử lý tệp logo.';
                    status.className = 'dashboard-password-status is-error';
                }
            } finally {
                fileInput.value = '';
            }
        });
    }

    function getDashboardDialogContent(type) {
        const user = state.dashboardUser || {};
        return {
            profile: {
                title: 'Hồ sơ & Thương hiệu Studio',
                html: buildProfileFormHtml(user)
            },
            account: {
                title: 'Tài khoản & Cấp quyền truy cập',
                html: Number(user.id) === 1
                    ? `<p class="dashboard-dialog-message" style="margin-bottom:.85rem;">Hệ thống đã khóa đăng ký tự do và đăng nhập Google công khai. Chỉ chủ Studio và các tài khoản được cấp bên dưới mới có thể đăng nhập quản trị.</p>
                    <form class="dashboard-password-form" id="dashboardCreateStaffForm" style="margin-bottom:1rem;">
                        <label>Tên nhân sự / cộng tác viên
                            <input name="name" type="text" required placeholder="VD: Minh Anh Photographer">
                        </label>
                        <label>Email đăng nhập
                            <input name="email" type="email" required placeholder="nhanvien@picflowpro.com">
                        </label>
                        <label>Số điện thoại
                            <input name="phone" type="tel" placeholder="0901 234 567">
                        </label>
                        <label>Mật khẩu cấp (tối thiểu 6 ký tự)
                            <input name="password" type="password" minlength="6" required placeholder="Nhập mật khẩu cấp">
                        </label>
                        <button class="button button-primary dashboard-password-submit" type="submit">Cấp tài khoản mới</button>
                        <p class="dashboard-password-status" id="dashboardStaffStatus" role="status"></p>
                    </form>
                    <div id="dashboardStaffList" class="dashboard-staff-list" style="display:flex;flex-direction:column;gap:.5rem;">Đang tải danh sách tài khoản...</div>`
                    : '<p class="dashboard-dialog-message">Tài khoản nội bộ do quản trị viên cấp. Bạn có thể đổi mật khẩu tại mục Bảo mật.</p>'
            },
            settings: {
                title: 'Cài đặt giao diện',
                html: `<div class="dashboard-theme-options" role="group" aria-label="Chọn giao diện">
                    <button class="dashboard-theme-option" type="button" data-dashboard-theme-option="sage" aria-pressed="false">
                        <span class="dashboard-theme-option-icon" aria-hidden="true">☼</span>
                        <strong>Giao diện sáng</strong>
                        <small>Sáng rõ, tinh tế và dễ quan sát.</small>
                    </button>
                    <button class="dashboard-theme-option" type="button" data-dashboard-theme-option="dark" aria-pressed="false">
                        <span class="dashboard-theme-option-icon" aria-hidden="true">◐</span>
                        <strong>Giao diện tối</strong>
                        <small>Nền trầm, chữ sáng, dịu mắt.</small>
                    </button>
                </div>
                <p class="dashboard-theme-status" id="dashboardThemeStatus" role="status" aria-live="polite"></p>`
            },
            security: {
                title: 'Bảo mật',
                html: `<form class="dashboard-password-form" id="dashboardPasswordForm">
                    <label>Mật khẩu hiện tại
                        <input name="old_password" type="password" autocomplete="current-password" required>
                    </label>
                    <label>Mật khẩu mới
                        <input name="new_password" type="password" autocomplete="new-password" minlength="6" required>
                    </label>
                    <label>Xác nhận mật khẩu mới
                        <input name="confirm_password" type="password" autocomplete="new-password" minlength="6" required>
                    </label>
                    <button class="button button-primary dashboard-password-submit" type="submit">Đổi mật khẩu</button>
                    <p class="dashboard-password-status" id="dashboardPasswordStatus" role="status" aria-live="polite"></p>
                </form>`
            },
            activity: {
                title: 'Lịch sử hoạt động',
                message: 'Lịch sử hoạt động chi tiết hiện chưa có dữ liệu hiển thị.'
            },
            cloud: {
                title: 'Đồng bộ Cloud & GitHub Pages',
                html: (() => {
                    const cfg = API.getCloudConfig ? API.getCloudConfig() : {};
                    return `<p class="dashboard-dialog-message" style="margin-bottom:.85rem;">Khi deploy lên GitHub Pages (static), link chia sẻ đã tự chứa thông tin album. Bạn có thể cấu hình thêm API Key Google Drive công khai và Firebase Realtime DB để đồng bộ lựa chọn ảnh của khách xuyên thiết bị.</p>
                    <form class="dashboard-password-form" id="dashboardCloudForm">
                        <label>Google Drive API Key (tùy chọn, để khách mở folder Drive thật trên GitHub Pages)
                            <input name="googleApiKey" type="text" value="${escapeHtml(cfg.googleApiKey || '')}" placeholder="AIzaSy...">
                        </label>
                        <label>Firebase Realtime Database URL (tùy chọn, đồng bộ ❤️ & bình luận xuyên thiết bị)
                            <input name="firebaseDbUrl" type="url" value="${escapeHtml(cfg.firebaseDbUrl || '')}" placeholder="https://your-project-default-rtdb.firebaseio.com">
                        </label>
                        <button class="button button-primary dashboard-password-submit" type="submit">Lưu cấu hình Cloud</button>
                        <p class="dashboard-password-status" id="dashboardCloudStatus" role="status"></p>
                    </form>`;
                })()
            }
        }[type] || null;
    }

    function renderDashboardSettingsSection(type) {
        const content = getDashboardDialogContent(type);
        if (!content) return;
        const panel = document.getElementById('dashboardSettingsPanel');
        panel.innerHTML = `<h3>${content.title}</h3>${content.html || `<p class="dashboard-dialog-message">${content.message}</p>`}`;
        document.querySelectorAll('[data-dashboard-setting-section]').forEach(button => {
            if (button.dataset.dashboardSettingSection === type) {
                button.setAttribute('aria-current', 'page');
            } else {
                button.removeAttribute('aria-current');
            }
        });
        if (type === 'settings') Theme.syncDashboardThemeButtons();
        if (type === 'account') loadStaffAccountsIntoPanel();
        if (type === 'profile') bindProfileBrandingControls();
    }

    async function loadStaffAccountsIntoPanel() {
        const listEl = document.getElementById('dashboardStaffList');
        if (!listEl || !API.callJson) return;
        try {
            const { ok, result } = await API.callJson({ action: 'list_staff_accounts' });
            if (!ok || !result?.success) {
                listEl.textContent = '';
                return;
            }
            const accounts = Array.isArray(result.accounts) ? result.accounts : [];
            listEl.replaceChildren();
            accounts.forEach(acc => {
                const row = document.createElement('div');
                row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:.5rem;padding:.55rem .7rem;border:1px solid var(--border);border-radius:10px;font-size:.82rem;';
                const info = document.createElement('div');
                info.innerHTML = `<strong>${escapeHtml(acc.name)}</strong><br><small style="color:var(--muted);">${escapeHtml(acc.email)} · ${acc.status === 'disabled' ? 'Đang khóa' : 'Đang hoạt động'}</small>`;
                row.appendChild(info);
                if (API.isCloudAlbumMode() || Number(acc.id) !== 1) {
                    const actions = document.createElement('div');
                    actions.style.cssText = 'display:flex;gap:.35rem;';
                    const toggleBtn = document.createElement('button');
                    toggleBtn.type = 'button';
                    toggleBtn.className = 'button';
                    toggleBtn.textContent = acc.status === 'disabled' ? 'Mở khóa' : 'Khóa';
                    toggleBtn.addEventListener('click', async () => {
                        await API.callJson({ action: 'toggle_staff_account', user_id: acc.id });
                        loadStaffAccountsIntoPanel();
                    });
                    const delBtn = document.createElement('button');
                    delBtn.type = 'button';
                    delBtn.className = 'button';
                    delBtn.textContent = 'Xóa';
                    delBtn.addEventListener('click', async () => {
                        await API.callJson({ action: 'delete_staff_account', user_id: acc.id });
                        loadStaffAccountsIntoPanel();
                    });
                    actions.append(toggleBtn, delBtn);
                    row.appendChild(actions);
                }
                listEl.appendChild(row);
            });
        } catch {
            listEl.textContent = 'Không thể tải danh sách tài khoản.';
        }
    }

    function openDashboardDialog(type) {
        const title = document.getElementById('dashboardDialogTitle');
        const body = document.getElementById('dashboardDialogBody');
        const dialogContent = document.querySelector('.dashboard-dialog-content');
        const userPanel = document.getElementById('userPanel');

        if (type === 'settings-menu') {
            title.textContent = 'Cài đặt';
            dialogContent.classList.add('has-settings-sidebar');
            body.innerHTML = `<div class="dashboard-settings-layout">
                <nav class="dashboard-settings-nav" aria-label="Danh mục cài đặt">
                    <button type="button" data-dashboard-setting-section="settings">Cài đặt giao diện</button>
                    <button type="button" data-dashboard-setting-section="profile">Thông tin cá nhân</button>
                    <button type="button" data-dashboard-setting-section="account">Tài khoản</button>
                    <button type="button" data-dashboard-setting-section="security">Bảo mật</button>
                    <button type="button" data-dashboard-setting-section="cloud">Đồng bộ GitHub Pages</button>
                    <button type="button" data-dashboard-setting-section="activity">Lịch sử hoạt động</button>
                </nav>
                <section class="dashboard-settings-panel" id="dashboardSettingsPanel" aria-live="polite"></section>
            </div>`;
            renderDashboardSettingsSection('settings');
        } else {
            dialogContent.classList.remove('has-settings-sidebar');
            const content = getDashboardDialogContent(type);
            if (!content) return;
            title.textContent = content.title;
            body.innerHTML = content.html || `<p class="dashboard-dialog-message">${content.message}</p>`;
            if (type === 'account') loadStaffAccountsIntoPanel();
            if (type === 'profile') bindProfileBrandingControls();
        }

        document.getElementById('dashboardDialog').classList.add('is-open');
        userPanel.classList.remove('open');
        userPanel.setAttribute('aria-expanded', 'false');
    }

    async function submitProfileForm(profileForm, onSaved) {
        const fd = new FormData(profileForm);
        const st = document.getElementById('dashboardProfileStatus');
        const btn = profileForm.querySelector('[type="submit"]');
        if (btn) btn.disabled = true;
        if (st) {
            st.textContent = 'Đang lưu thương hiệu Studio...';
            st.className = 'dashboard-password-status';
        }
        try {
            const { ok, result } = await API.callJson({
                action: 'update_studio_profile',
                name: String(fd.get('name') || '').trim(),
                phone: String(fd.get('phone') || '').trim(),
                logo: String(fd.get('logo') || '').trim()
            });
            if (!ok || !result?.success) throw new Error(result?.message || 'Không thể lưu thông tin Studio.');
            state.dashboardUser = result.user;
            updateDashboardUser(result.user);
            if (typeof onSaved === 'function') onSaved(result.user);
            if (st) {
                st.textContent = result.message || 'Đã cập nhật tên và logo Studio.';
                st.className = 'dashboard-password-status is-success';
            }
        } catch (err) {
            if (st) {
                st.textContent = err.message || 'Lỗi khi lưu thông tin Studio.';
                st.className = 'dashboard-password-status is-error';
            }
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    async function handlePasswordSubmit(event) {
        const profileForm = event.target.closest('#dashboardProfileForm');
        if (profileForm) {
            event.preventDefault();
            await submitProfileForm(profileForm);
            return;
        }
        const staffForm = event.target.closest('#dashboardCreateStaffForm');
        if (staffForm) {
            event.preventDefault();
            const fd = new FormData(staffForm);
            const st = document.getElementById('dashboardStaffStatus');
            const btn = staffForm.querySelector('[type="submit"]');
            if (btn) btn.disabled = true;
            try {
                const { ok, result } = await API.callJson({
                    action: 'create_staff_account',
                    name: fd.get('name'),
                    email: fd.get('email'),
                    phone: fd.get('phone'),
                    password: fd.get('password')
                });
                if (!ok || !result?.success) throw new Error(result?.message || 'Không thể cấp tài khoản.');
                staffForm.reset();
                if (st) {
                    st.textContent = result.message || 'Đã cấp tài khoản.';
                    st.className = 'dashboard-password-status is-success';
                }
                loadStaffAccountsIntoPanel();
            } catch (err) {
                if (st) {
                    st.textContent = err.message || 'Lỗi khi cấp tài khoản.';
                    st.className = 'dashboard-password-status is-error';
                }
            } finally {
                if (btn) btn.disabled = false;
            }
            return;
        }
        const cloudForm = event.target.closest('#dashboardCloudForm');
        if (cloudForm) {
            event.preventDefault();
            const fd = new FormData(cloudForm);
            try { await API.saveCloudConfig({
                googleApiKey: fd.get('googleApiKey'),
                firebaseDbUrl: fd.get('firebaseDbUrl')
            }); } catch (error) { document.getElementById('dashboardCloudStatus').textContent=error.message; return; }
            const st = document.getElementById('dashboardCloudStatus');
            if (st) {
                st.textContent = 'Đã lưu cấu hình Cloud. Các link chia sẻ mới sẽ tự động đính kèm cấu hình này.';
                st.classList.add('is-success');
            }
            return;
        }
        const form = event.target.closest('#dashboardPasswordForm');
        if (!form) return;
        event.preventDefault();

        const formData = new FormData(form);
        const newPassword = String(formData.get('new_password') || '');
        const confirmPassword = String(formData.get('confirm_password') || '');
        const status = document.getElementById('dashboardPasswordStatus');
        const submitButton = form.querySelector('[type="submit"]');

        if (newPassword !== confirmPassword) {
            status.textContent = 'Xác nhận mật khẩu mới không khớp.';
            status.classList.add('is-error');
            status.classList.remove('is-success');
            return;
        }

        formData.set('action', 'change_password');
        submitButton.disabled = true;
        status.textContent = 'Đang cập nhật mật khẩu...';
        status.classList.remove('is-error', 'is-success');

        try {
            const { ok, text } = await API.submitFormData(formData);
            if (!ok || text !== 'success') {
                throw new Error(text || 'Không thể đổi mật khẩu. Vui lòng thử lại.');
            }
            form.reset();
            status.textContent = 'Đổi mật khẩu thành công.';
            status.classList.add('is-success');
        } catch (error) {
            status.textContent = error.message || 'Không thể kết nối máy chủ.';
            status.classList.add('is-error');
        } finally {
            submitButton.disabled = false;
        }
    }

    global.PhotoSelectDialog = {
        updateDashboardUser,
        buildProfileFormHtml,
        bindProfileBrandingControls,
        submitProfileForm,
        renderDashboardSettingsSection,
        openDashboardDialog,
        handlePasswordSubmit
    };
})(window);
