/**
 * Controller cho các trang Quản trị ADMIN:
 * - /admin (Dashboard + Nhật ký hoạt động)
 * - /admin/users (Quản lý tài khoản USER con)
 * - /admin/permissions (Ma trận phân quyền 7 quyền chi tiết)
 * - /admin/albums (Quản lý album, tải ảnh lên, cấp quyền USER vào từng album)
 */
(function initAdminPages(global) {
    const API = global.PhotoSelectAPI;
    const Auth = global.PhotoSelectAuth;
    const Shell = global.PhotoSelectShell;

    function permCheckboxHtml(perms = {}, prefix = 'perm_') {
        return Object.entries(Shell.PERM_LABELS).map(([key, label]) => {
            const checked = perms[key] ? ' checked' : '';
            return `<label class="perm-toggle">
                <span>${Shell.escapeHtml(label)}</span>
                <input type="checkbox" name="${prefix}${key}" data-perm-key="${key}"${checked}>
            </label>`;
        }).join('');
    }

    function collectPermsFromContainer(container) {
        const perms = {};
        Object.keys(Shell.PERM_LABELS).forEach(k => {
            const cb = container.querySelector(`[data-perm-key="${k}"]`);
            perms[k] = Boolean(cb?.checked);
        });
        return perms;
    }

    async function initDashboard(user) {
        Shell.renderShell(user, { activeKey: 'admin', pageTitle: 'Dashboard Quản trị ADMIN' });
        const tbody = document.getElementById('adminAuditBody');
        const userFilter = document.getElementById('auditUserFilter');

        async function loadLogs(filterUid = 0) {
            const { ok, result } = await API.callJson({ action: 'admin_list_audit_logs', user_id: Number(filterUid || 0), limit: 60 });
            if (!ok || !result?.success) return;
            const logs = result.logs || [];
            tbody.innerHTML = logs.length
                ? logs.map(log => `<tr>
                    <td>${Shell.escapeHtml(Shell.formatDateTime(log.created_at))}</td>
                    <td><strong>${Shell.escapeHtml(log.actor_name || 'Hệ thống')}</strong><br><small style="color:var(--muted);">${Shell.escapeHtml(log.actor_role || '')}</small></td>
                    <td><code>${Shell.escapeHtml(log.action)}</code></td>
                    <td>${Shell.escapeHtml(log.details || '-')}</td>
                    <td><small style="font-family:var(--font-mono);color:var(--muted);">${Shell.escapeHtml(log.ip_address || '')}</small></td>
                </tr>`).join('')
                : '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:1.5rem;">Chưa có nhật ký hoạt động nào.</td></tr>';
        }

        const [sumRes, usersRes] = await Promise.all([
            API.callJson({ action: 'admin_dashboard_summary' }),
            API.callJson({ action: 'admin_list_users' })
        ]);
        if (sumRes.ok && sumRes.result?.success) {
            const s = sumRes.result.stats || {};
            document.getElementById('statTotalUsers').textContent = String(s.totalUsers ?? 0);
            document.getElementById('statActiveUsers').textContent = String(s.activeUsers ?? 0);
            document.getElementById('statLockedUsers').textContent = String(s.lockedUsers ?? 0);
            document.getElementById('statTotalAlbums').textContent = String(s.totalAlbums ?? 0);
            document.getElementById('statTotalPhotos').textContent = String(s.totalPhotos ?? 0);
            document.getElementById('statTotalSelections').textContent = String(s.totalSelections ?? 0);
        }
        if (usersRes.ok && usersRes.result?.success && userFilter) {
            (usersRes.result.accounts || []).forEach(acc => {
                const opt = document.createElement('option');
                opt.value = String(acc.id);
                opt.textContent = `${acc.name} (${acc.role === 'admin' ? 'ADMIN' : acc.username || acc.email})`;
                userFilter.appendChild(opt);
            });
            userFilter.addEventListener('change', () => loadLogs(userFilter.value));
        }
        await loadLogs(0);
    }

    async function initUsers() {
        const user = await Auth.ready();
        if (!user) return;
        Shell.renderShell(user, { activeKey: 'admin-users', pageTitle: 'Quản lý tài khoản USER' });

        let allAccounts = [];
        const tbody = document.getElementById('usersTableBody');
        const searchEl = document.getElementById('userSearchInput');
        const statusEl = document.getElementById('userStatusFilter');
        const userModal = document.getElementById('userModalBackdrop');
        const userForm = document.getElementById('adminUserForm');
        const resetModal = document.getElementById('resetPwModalBackdrop');
        const resetForm = document.getElementById('adminResetPwForm');

        function renderTable() {
            const q = String(searchEl.value || '').trim().toLowerCase();
            const st = String(statusEl.value || 'all');
            const filtered = allAccounts.filter(acc => {
                if (st !== 'all' && acc.status !== st) return false;
                if (!q) return true;
                return [acc.name, acc.username, acc.email, acc.phone].join(' ').toLowerCase().includes(q);
            });

            tbody.innerHTML = filtered.length
                ? filtered.map(acc => {
                    const isAdmin = acc.role === 'admin';
                    const isLocked = acc.status === 'locked' || acc.status === 'disabled';
                    const permCount = Object.values(acc.permissions || {}).filter(Boolean).length;
                    const actions = isAdmin
                        ? '<span style="font-size:.76rem;color:var(--muted);">Tài khoản gốc (Không xóa/khóa)</span>'
                        : `<div style="display:flex;gap:.35rem;flex-wrap:wrap;">
                            <button class="rbac-btn rbac-btn-sm" data-act="edit" data-id="${acc.id}" type="button">Sửa</button>
                            <button class="rbac-btn rbac-btn-sm" data-act="reset" data-id="${acc.id}" type="button">Đặt lại MK</button>
                            <button class="rbac-btn rbac-btn-sm" data-act="toggle" data-id="${acc.id}" type="button">${isLocked ? 'Mở khóa' : 'Khóa'}</button>
                            <button class="rbac-btn rbac-btn-sm rbac-btn-danger" data-act="delete" data-id="${acc.id}" type="button">Xóa</button>
                        </div>`;
                    return `<tr>
                        <td><strong>${Shell.escapeHtml(acc.name)}</strong><br><small style="color:var(--muted);">@${Shell.escapeHtml(acc.username || '-')}</small></td>
                        <td>${Shell.escapeHtml(acc.email)}<br><small style="color:var(--muted);">${Shell.escapeHtml(acc.phone || 'Chưa có SĐT')}</small></td>
                        <td><span class="rbac-badge ${isAdmin ? 'badge-admin' : 'badge-user'}">${isAdmin ? 'ADMIN' : 'USER'}</span></td>
                        <td>${isAdmin ? 'Toàn quyền (7/7)' : `${permCount}/7 quyền · ${acc.album_count || 0} album`}</td>
                        <td><small>${Shell.escapeHtml(Shell.formatDateTime(acc.created_at))}</small><br><small style="color:var(--muted);">ĐN: ${Shell.escapeHtml(Shell.formatDateTime(acc.last_login_at))}</small></td>
                        <td><span class="rbac-badge ${isLocked ? 'badge-locked' : 'badge-active'}">${isLocked ? 'Đang khóa' : 'Hoạt động'}</span></td>
                        <td>${actions}</td>
                    </tr>`;
                }).join('')
                : '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:1.5rem;">Không tìm thấy tài khoản phù hợp.</td></tr>';
        }

        async function loadUsers() {
            const { ok, result } = await API.callJson({ action: 'admin_list_users' });
            if (!ok || !result?.success) {
                Shell.showBanner('usersPageAlert', result?.message || 'Không thể tải danh sách tài khoản.', 'error');
                return;
            }
            allAccounts = result.accounts || [];
            renderTable();
        }

        function openUserModal(account = null) {
            userForm.reset();
            const isEdit = Boolean(account);
            document.getElementById('userModalTitle').textContent = isEdit ? `Chỉnh sửa tài khoản: ${account.name}` : 'Tạo tài khoản USER mới';
            document.getElementById('userModalId').value = isEdit ? String(account.id) : '';
            document.getElementById('userModalName').value = account?.name || '';
            document.getElementById('userModalUsername').value = account?.username || '';
            document.getElementById('userModalEmail').value = account?.email || '';
            document.getElementById('userModalPhone').value = account?.phone || '';
            const pwWrap = document.getElementById('userModalPasswordWrap');
            const pwInput = document.getElementById('userModalPassword');
            pwWrap.style.display = isEdit ? 'none' : 'grid';
            pwInput.required = !isEdit;
            document.getElementById('userModalPermsGrid').innerHTML = permCheckboxHtml(account?.permissions || { view_album: true });
            Shell.showBanner('userModalAlert', '');
            userModal.classList.add('is-open');
        }

        document.getElementById('openCreateUserBtn')?.addEventListener('click', () => openUserModal(null));
        document.getElementById('closeUserModalBtn')?.addEventListener('click', () => userModal.classList.remove('is-open'));
        document.getElementById('closeResetModalBtn')?.addEventListener('click', () => resetModal.classList.remove('is-open'));
        searchEl.addEventListener('input', renderTable);
        statusEl.addEventListener('change', renderTable);

        userForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const id = Number(document.getElementById('userModalId').value || 0);
            const payload = {
                action: id ? 'admin_update_user' : 'admin_create_user',
                user_id: id || undefined,
                name: document.getElementById('userModalName').value,
                username: document.getElementById('userModalUsername').value,
                email: document.getElementById('userModalEmail').value,
                phone: document.getElementById('userModalPhone').value,
                permissions: collectPermsFromContainer(document.getElementById('userModalPermsGrid'))
            };
            if (!id) payload.password = document.getElementById('userModalPassword').value;
            const { ok, result } = await API.callJson(payload);
            if (!ok || !result?.success) {
                Shell.showBanner('userModalAlert', result?.message || 'Không thể lưu tài khoản.', 'error');
                return;
            }
            userModal.classList.remove('is-open');
            Shell.showBanner('usersPageAlert', result.message || 'Đã lưu tài khoản thành công.', 'success');
            await loadUsers();
        });

        resetForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const newPw = document.getElementById('resetNewPwInput').value;
            const confirmPw = document.getElementById('resetConfirmPwInput').value;
            if (newPw !== confirmPw) {
                Shell.showBanner('resetModalAlert', 'Mật khẩu xác nhận không khớp.', 'error');
                return;
            }
            const { ok, result } = await API.callJson({
                action: 'admin_reset_user_password',
                user_id: Number(document.getElementById('resetTargetUserId').value),
                new_password: newPw
            });
            if (!ok || !result?.success) {
                Shell.showBanner('resetModalAlert', result?.message || 'Không thể đặt lại mật khẩu.', 'error');
                return;
            }
            resetModal.classList.remove('is-open');
            Shell.showBanner('usersPageAlert', result.message || 'Đã đặt lại mật khẩu.', 'success');
        });

        tbody.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-act]');
            if (!btn) return;
            const uid = Number(btn.dataset.id);
            const acc = allAccounts.find(u => Number(u.id) === uid);
            if (!acc) return;
            const act = btn.dataset.act;
            if (act === 'edit') {
                openUserModal(acc);
            } else if (act === 'reset') {
                resetForm.reset();
                document.getElementById('resetTargetUserId').value = String(acc.id);
                document.getElementById('resetModalTargetLabel').textContent = `Tài khoản: ${acc.name} (${acc.email})`;
                Shell.showBanner('resetModalAlert', '');
                resetModal.classList.add('is-open');
            } else if (act === 'toggle') {
                const { ok, result } = await API.callJson({ action: 'admin_toggle_user_status', user_id: uid });
                if (!ok || !result?.success) {
                    Shell.showBanner('usersPageAlert', result?.message || 'Thao tác thất bại.', 'error');
                    return;
                }
                Shell.showBanner('usersPageAlert', result.message || 'Đã cập nhật trạng thái tài khoản.', 'success');
                await loadUsers();
            } else if (act === 'delete') {
                if (!global.confirm(`Xóa vĩnh viễn tài khoản "${acc.name}" (${acc.email})? Thao tác này không thể hoàn tác.`)) return;
                const { ok, result } = await API.callJson({ action: 'admin_delete_user', user_id: uid });
                if (!ok || !result?.success) {
                    Shell.showBanner('usersPageAlert', result?.message || 'Không thể xóa tài khoản.', 'error');
                    return;
                }
                Shell.showBanner('usersPageAlert', result.message || 'Đã xóa tài khoản.', 'success');
                await loadUsers();
            }
        });

        await loadUsers();
    }

    async function initPermissions() {
        const user = await Auth.ready();
        if (!user) return;
        Shell.renderShell(user, { activeKey: 'admin-permissions', pageTitle: 'Ma trận phân quyền USER' });

        const tbody = document.getElementById('permMatrixBody');
        const permKeys = Object.keys(Shell.PERM_LABELS);

        async function loadMatrix() {
            const { ok, result } = await API.callJson({ action: 'admin_list_users' });
            if (!ok || !result?.success) return;
            const subUsers = (result.accounts || []).filter(u => u.role !== 'admin');
            tbody.innerHTML = subUsers.length
                ? subUsers.map(u => {
                    const cells = permKeys.map(k => {
                        const checked = u.permissions?.[k] ? ' checked' : '';
                        return `<td style="text-align:center;"><input type="checkbox" data-uid="${u.id}" data-perm="${k}"${checked} style="width:17px;height:17px;accent-color:#171717;cursor:pointer;"></td>`;
                    }).join('');
                    return `<tr data-user-row="${u.id}">
                        <td><strong>${Shell.escapeHtml(u.name)}</strong><br><small style="color:var(--muted);">@${Shell.escapeHtml(u.username || u.email)}</small></td>
                        ${cells}
                        <td><button class="rbac-btn rbac-btn-primary rbac-btn-sm" data-save-uid="${u.id}" type="button">Lưu quyền</button></td>
                    </tr>`;
                }).join('')
                : `<tr><td colspan="${permKeys.length + 2}" style="text-align:center;color:var(--muted);padding:1.5rem;">Chưa có tài khoản USER con nào. Hãy tạo USER tại mục Quản lý tài khoản.</td></tr>`;
        }

        tbody.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-save-uid]');
            if (!btn) return;
            const uid = Number(btn.dataset.saveUid);
            const row = tbody.querySelector(`tr[data-user-row="${uid}"]`);
            const perms = {};
            permKeys.forEach(k => {
                const cb = row.querySelector(`input[data-perm="${k}"]`);
                perms[k] = Boolean(cb?.checked);
            });
            btn.disabled = true;
            const { ok, result } = await API.callJson({ action: 'admin_update_permissions', user_id: uid, permissions: perms });
            btn.disabled = false;
            if (!ok || !result?.success) {
                Shell.showBanner('permPageAlert', result?.message || 'Lỗi khi lưu phân quyền.', 'error');
                return;
            }
            Shell.showBanner('permPageAlert', result.message || 'Đã cập nhật quyền thành công.', 'success');
        });

        await loadMatrix();
    }

    async function initAlbums() {
        const user = await Auth.ready();
        if (!user) return;
        Shell.renderShell(user, { activeKey: 'admin-albums', pageTitle: 'Quản lý Album & Cấp quyền truy cập' });

        let allAlbums = [];
        let subUsers = [];

        const tbody = document.getElementById('adminAlbumsBody');
        const createModal = document.getElementById('createAlbumModal');
        const assignModal = document.getElementById('assignAlbumModal');
        const detailModal = document.getElementById('albumDetailModal');

        async function loadData() {
            const [aRes, uRes] = await Promise.all([
                API.callJson({ action: 'admin_list_albums' }),
                API.callJson({ action: 'admin_list_users' })
            ]);
            if (uRes.ok && uRes.result?.success) {
                subUsers = (uRes.result.accounts || []).filter(u => u.role !== 'admin');
            }
            if (aRes.ok && aRes.result?.success) {
                allAlbums = (aRes.result.albums || []).filter(a => !a.deleted_at);
                renderAlbumsTable();
            }
        }

        function renderAlbumsTable() {
            tbody.innerHTML = allAlbums.length
                ? allAlbums.map(a => {
                    const assigned = Array.isArray(a.assigned_users) ? a.assigned_users : [];
                    const assignedHtml = assigned.length
                        ? assigned.map(g => `<span class="rbac-badge badge-user">${Shell.escapeHtml(g.user_name)}</span>`).join(' ')
                        : '<small style="color:var(--muted);">Chỉ Admin / Chủ sở hữu</small>';
                    return `<tr>
                        <td><strong>${Shell.escapeHtml(a.album_name)}</strong><br><small style="color:var(--muted);">Nguồn: ${Shell.escapeHtml(a.source_type === 'upload' ? 'Tải lên trực tiếp' : 'Google Drive')} · ${a.uploaded_count || 0} ảnh upload</small></td>
                        <td>${Shell.escapeHtml(a.owner_name || 'ADMIN')}</td>
                        <td>${assignedHtml}</td>
                        <td>${Number(a.allow_save) === 1 ? 'Khách được lưu' : 'Khách chỉ xem'}</td>
                        <td>
                            <div style="display:flex;gap:.35rem;flex-wrap:wrap;">
                                <button class="rbac-btn rbac-btn-sm" data-album-act="detail" data-id="${a.id}" type="button">Ảnh &amp; Sửa</button>
                                <button class="rbac-btn rbac-btn-primary rbac-btn-sm" data-album-act="assign" data-id="${a.id}" type="button">Cấp USER</button>
                                <button class="rbac-btn rbac-btn-sm rbac-btn-danger" data-album-act="delete" data-id="${a.id}" type="button">Xóa</button>
                            </div>
                        </td>
                    </tr>`;
                }).join('')
                : '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:1.5rem;">Chưa có album nào.</td></tr>';
        }

        document.getElementById('openCreateAlbumBtn')?.addEventListener('click', () => {
            document.getElementById('adminCreateAlbumForm').reset();
            Shell.showBanner('createAlbumAlert', '');
            createModal.classList.add('is-open');
        });
        document.getElementById('closeCreateAlbumBtn')?.addEventListener('click', () => createModal.classList.remove('is-open'));
        document.getElementById('closeAssignAlbumBtn')?.addEventListener('click', () => assignModal.classList.remove('is-open'));
        document.getElementById('closeAlbumDetailBtn')?.addEventListener('click', () => detailModal.classList.remove('is-open'));

        document.getElementById('adminCreateAlbumForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const rawDrive = document.getElementById('newAlbumDriveUrl').value.trim();
            const match = rawDrive.match(/\/folders\/([a-zA-Z0-9_-]+)/) || rawDrive.match(/[?&]id=([a-zA-Z0-9_-]+)/);
            const folderId = match ? match[1] : (/^[a-zA-Z0-9_-]+$/.test(rawDrive) ? rawDrive : '');
            const { ok, result } = await API.callJson({
                action: 'save_album',
                album_name: document.getElementById('newAlbumName').value.trim(),
                folder_id: folderId,
                source_type: folderId ? 'drive' : 'upload',
                description: document.getElementById('newAlbumDesc').value.trim(),
                allow_save: document.getElementById('newAlbumAllowSave').checked
            });
            if (!ok || !result?.success) {
                Shell.showBanner('createAlbumAlert', result?.message || 'Không thể tạo album.', 'error');
                return;
            }
            createModal.classList.remove('is-open');
            Shell.showBanner('adminAlbumsAlert', 'Đã tạo album mới thành công.', 'success');
            await loadData();
        });

        function openAssignModal(album) {
            document.getElementById('assignAlbumId').value = String(album.id);
            document.getElementById('assignAlbumTitle').textContent = `Cấp quyền truy cập: ${album.album_name}`;
            const existingMap = new Map((album.assigned_users || []).map(g => [Number(g.user_id), g]));
            const listEl = document.getElementById('assignUsersList');
            listEl.innerHTML = subUsers.length
                ? subUsers.map(u => {
                    const g = existingMap.get(Number(u.id));
                    const isAssigned = Boolean(g);
                    return `<div data-assign-uid="${u.id}" style="padding:.8rem;border:1px solid var(--border);border-radius:12px;background:var(--bg);display:grid;gap:.55rem;">
                        <label style="display:flex;align-items:center;gap:.55rem;font-weight:700;cursor:pointer;">
                            <input type="checkbox" class="assign-enable-cb"${isAssigned ? ' checked' : ''} style="width:17px;height:17px;">
                            <span>${Shell.escapeHtml(u.name)} <small style="color:var(--muted);">(@${Shell.escapeHtml(u.username || u.email)})</small></span>
                        </label>
                        <div style="display:flex;gap:.7rem;flex-wrap:wrap;font-size:.78rem;">
                            <label><input type="checkbox" data-flag="can_view"${!g || g.can_view ? ' checked' : ''}> Xem</label>
                            <label><input type="checkbox" data-flag="can_edit"${g?.can_edit ? ' checked' : ''}> Sửa</label>
                            <label><input type="checkbox" data-flag="can_upload"${g?.can_upload ? ' checked' : ''}> Upload ảnh</label>
                            <label><input type="checkbox" data-flag="can_download"${g?.can_download ? ' checked' : ''}> Tải xuống</label>
                            <label><input type="checkbox" data-flag="can_delete"${g?.can_delete ? ' checked' : ''}> Xóa</label>
                        </div>
                    </div>`;
                }).join('')
                : '<p style="color:var(--muted);">Chưa có USER con nào để cấp quyền.</p>';
            Shell.showBanner('assignAlbumAlert', '');
            assignModal.classList.add('is-open');
        }

        document.getElementById('adminAssignAlbumForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const albumId = Number(document.getElementById('assignAlbumId').value);
            const assignments = [];
            document.querySelectorAll('#assignUsersList [data-assign-uid]').forEach(row => {
                if (!row.querySelector('.assign-enable-cb')?.checked) return;
                assignments.push({
                    user_id: Number(row.dataset.assignUid),
                    can_view: Boolean(row.querySelector('[data-flag="can_view"]')?.checked),
                    can_edit: Boolean(row.querySelector('[data-flag="can_edit"]')?.checked),
                    can_upload: Boolean(row.querySelector('[data-flag="can_upload"]')?.checked),
                    can_download: Boolean(row.querySelector('[data-flag="can_download"]')?.checked),
                    can_delete: Boolean(row.querySelector('[data-flag="can_delete"]')?.checked)
                });
            });
            const { ok, result } = await API.callJson({ action: 'admin_assign_album_users', album_id: albumId, assignments });
            if (!ok || !result?.success) {
                Shell.showBanner('assignAlbumAlert', result?.message || 'Lỗi khi cấp quyền.', 'error');
                return;
            }
            assignModal.classList.remove('is-open');
            Shell.showBanner('adminAlbumsAlert', result.message || 'Đã cập nhật quyền truy cập album.', 'success');
            await loadData();
        });

        async function openAlbumDetail(albumId) {
            const { ok, result } = await API.callJson({ action: 'load_album_detail', album_id: albumId });
            if (!ok || !result?.success) {
                Shell.showBanner('adminAlbumsAlert', result?.message || 'Không thể mở chi tiết album.', 'error');
                return;
            }
            const alb = result.album;
            const photos = result.photos || [];
            document.getElementById('detailAlbumId').value = String(alb.id);
            document.getElementById('detailAlbumTitle').textContent = alb.album_name;
            document.getElementById('detailEditName').value = alb.album_name || '';
            document.getElementById('detailEditDesc').value = alb.description || '';
            document.getElementById('detailEditAllowSave').checked = Number(alb.allow_save) === 1;
            const prefix = API.getAppBasePrefix();
            const grid = document.getElementById('detailPhotosGrid');
            grid.innerHTML = photos.length
                ? photos.map(p => `<div class="rbac-photo-card">
                    <img src="${Shell.escapeHtml(prefix + p.url)}" alt="${Shell.escapeHtml(p.file_name)}">
                    <div class="rbac-photo-meta">
                        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${Shell.escapeHtml(p.file_name)}</span>
                        <div style="display:flex;gap:.25rem;">
                            <a class="rbac-btn rbac-btn-sm" href="${Shell.escapeHtml(prefix + p.download_url)}">Tải</a>
                            <button class="rbac-btn rbac-btn-sm rbac-btn-danger" data-del-photo="${p.id}" type="button">×</button>
                        </div>
                    </div>
                </div>`).join('')
                : '<p style="color:var(--muted);grid-column:1/-1;">Chưa có ảnh tải lên trực tiếp trong album này.</p>';
            Shell.showBanner('detailModalAlert', '');
            detailModal.classList.add('is-open');
        }

        document.getElementById('detailSaveInfoForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const aid = Number(document.getElementById('detailAlbumId').value);
            const { ok, result } = await API.callJson({
                action: 'update_album_info',
                album_id: aid,
                album_name: document.getElementById('detailEditName').value,
                description: document.getElementById('detailEditDesc').value,
                allow_save: document.getElementById('detailEditAllowSave').checked
            });
            Shell.showBanner('detailModalAlert', result?.message || (ok ? 'Đã lưu.' : 'Lỗi lưu.'), ok && result?.success ? 'success' : 'error');
            if (ok && result?.success) await loadData();
        });

        document.getElementById('detailUploadBtn').addEventListener('click', async () => {
            const aid = Number(document.getElementById('detailAlbumId').value);
            const files = document.getElementById('detailUploadInput').files;
            if (!files || !files.length) {
                Shell.showBanner('detailModalAlert', 'Hãy chọn ít nhất 1 ảnh JPG/PNG/WEBP.', 'error');
                return;
            }
            const { ok, result } = await API.uploadFiles('upload_album_photos', { album_id: aid }, files);
            if (!ok || !result?.success) {
                Shell.showBanner('detailModalAlert', result?.message || 'Upload thất bại.', 'error');
                return;
            }
            document.getElementById('detailUploadInput').value = '';
            Shell.showBanner('detailModalAlert', result.message || 'Đã tải ảnh lên.', 'success');
            await openAlbumDetail(aid);
            await loadData();
        });

        document.getElementById('detailPhotosGrid').addEventListener('click', async (e) => {
            const delBtn = e.target.closest('[data-del-photo]');
            if (!delBtn) return;
            const pid = Number(delBtn.dataset.delPhoto);
            const aid = Number(document.getElementById('detailAlbumId').value);
            const { ok, result } = await API.callJson({ action: 'delete_uploaded_photo', photo_id: pid });
            if (ok && result?.success) {
                await openAlbumDetail(aid);
                await loadData();
            }
        });

        tbody.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-album-act]');
            if (!btn) return;
            const aid = Number(btn.dataset.id);
            const album = allAlbums.find(a => Number(a.id) === aid);
            if (!album) return;
            const act = btn.dataset.albumAct;
            if (act === 'assign') openAssignModal(album);
            else if (act === 'detail') await openAlbumDetail(aid);
            else if (act === 'delete') {
                if (!global.confirm(`Xóa album "${album.album_name}"?`)) return;
                const { ok, result } = await API.callJson({ action: 'delete_album', album_id: aid });
                if (ok && result?.success) {
                    Shell.showBanner('adminAlbumsAlert', 'Đã xóa album.', 'success');
                    await loadData();
                }
            }
        });

        await loadData();
    }

    global.PhotoSelectAdminPages = {
        initDashboard: async () => {
            const user = await Auth.ready();
            if (user) await initDashboard(user);
        },
        initUsers,
        initPermissions,
        initAlbums
    };
})(window);
