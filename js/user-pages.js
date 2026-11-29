/**
 * Controller cho không gian làm việc USER (và trang Profile dùng chung):
 * - /dashboard
 * - /my-albums
 * - /profile
 */
(function initUserPages(global) {
    const API = global.PhotoSelectAPI;
    const Auth = global.PhotoSelectAuth;
    const Shell = global.PhotoSelectShell;

    async function initDashboard() {
        const user = await Auth.ready();
        if (!user) return;
        Shell.renderShell(user, { activeKey: 'dashboard', pageTitle: 'Bảng điều khiển cá nhân' });

        document.getElementById('dashGreeting').textContent = `Xin chào, ${user.name}`;

        const permBadges = document.getElementById('dashPermsList');
        permBadges.innerHTML = Object.entries(Shell.PERM_LABELS).map(([k, label]) => {
            const granted = user.role === 'admin' || Boolean(user.permissions?.[k]);
            return `<span class="rbac-badge ${granted ? 'badge-active' : 'badge-locked'}">${granted ? '✓' : '✕'} ${Shell.escapeHtml(label)}</span>`;
        }).join(' ');

        const { ok, result } = await API.callJson({ action: 'user_dashboard_summary' });
        if (ok && result?.success) {
            const s = result.stats || {};
            document.getElementById('uStatAlbums').textContent = String(s.accessibleAlbums ?? 0);
            document.getElementById('uStatPhotos').textContent = String(s.uploadedPhotos ?? 0);
            document.getElementById('uStatPerms').textContent = `${s.activePermissions ?? 0}/7`;
            document.getElementById('uStatLastLogin').textContent = Shell.formatDateTime(s.lastLoginAt);

            const logs = result.recentLogs || [];
            document.getElementById('uRecentLogsBody').innerHTML = logs.length
                ? logs.map(l => `<tr>
                    <td>${Shell.escapeHtml(Shell.formatDateTime(l.created_at))}</td>
                    <td><code>${Shell.escapeHtml(l.action)}</code></td>
                    <td>${Shell.escapeHtml(l.details || '-')}</td>
                </tr>`).join('')
                : '<tr><td colspan="3" style="text-align:center;color:var(--muted);padding:1.2rem;">Chưa có lịch sử hoạt động.</td></tr>';
        }
    }

    async function initMyAlbums() {
        const user = await Auth.ready();
        if (!user) return;
        Shell.renderShell(user, { activeKey: 'my-albums', pageTitle: 'Album được cấp quyền' });

        const createBtn = document.getElementById('userCreateAlbumBtn');
        if (createBtn) {
            createBtn.style.display = Auth.hasPerm('create_album') ? 'inline-flex' : 'none';
        }

        const gridEl = document.getElementById('myAlbumsGrid');
        const createModal = document.getElementById('userCreateAlbumModal');
        const detailModal = document.getElementById('userAlbumDetailModal');
        let albums = [];

        async function loadMyAlbums() {
            const { ok, result } = await API.callJson({ action: 'load_albums' });
            if (!ok || !result?.success) {
                Shell.showBanner('myAlbumsAlert', result?.message || 'Không thể tải danh sách album.', 'error');
                return;
            }
            albums = result.data || [];
            if (!albums.length) {
                gridEl.innerHTML = '<div class="rbac-panel" style="grid-column:1/-1;text-align:center;color:var(--muted);">Hiện tại bạn chưa có album nào được ADMIN cấp quyền truy cập.</div>';
                return;
            }
            gridEl.innerHTML = albums.map(alb => {
                const acc = alb.effective_permissions || {};
                const tags = [];
                if (acc.view) tags.push('Xem');
                if (acc.edit) tags.push('Sửa');
                if (acc.upload) tags.push('Upload ảnh');
                if (acc.download) tags.push('Tải xuống');
                if (acc.delete) tags.push('Xóa');
                return `<article class="rbac-album-card">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:.5rem;">
                        <div>
                            <strong style="font-size:1rem;">${Shell.escapeHtml(alb.album_name)}</strong>
                            <div style="font-size:.76rem;color:var(--muted);margin-top:.2rem;">Chủ sở hữu: ${Shell.escapeHtml(alb.owner_name || 'Studio')}</div>
                        </div>
                        <span class="rbac-badge badge-user">${alb.uploaded_count || 0} ảnh</span>
                    </div>
                    <p style="margin:0;font-size:.82rem;color:var(--muted);">${Shell.escapeHtml(alb.description || 'Chưa có mô tả.')}</p>
                    <div style="display:flex;gap:.35rem;flex-wrap:wrap;">
                        ${tags.map(t => `<span class="rbac-badge badge-active">${t}</span>`).join('')}
                    </div>
                    <div style="display:flex;gap:.45rem;margin-top:auto;padding-top:.4rem;">
                        <button class="rbac-btn rbac-btn-primary rbac-btn-sm" data-open-album="${alb.id}" type="button">Mở Album</button>
                        ${acc.delete ? `<button class="rbac-btn rbac-btn-sm rbac-btn-danger" data-delete-album="${alb.id}" type="button">Xóa</button>` : ''}
                    </div>
                </article>`;
            }).join('');
        }

        createBtn?.addEventListener('click', () => {
            document.getElementById('userCreateAlbumForm').reset();
            Shell.showBanner('userCreateAlbumAlert', '');
            createModal.classList.add('is-open');
        });
        document.getElementById('closeUserCreateAlbumBtn')?.addEventListener('click', () => createModal.classList.remove('is-open'));
        document.getElementById('closeUserDetailModalBtn')?.addEventListener('click', () => detailModal.classList.remove('is-open'));

        document.getElementById('userCreateAlbumForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const rawDrive = document.getElementById('uNewAlbumDrive').value.trim();
            const match = rawDrive.match(/\/folders\/([a-zA-Z0-9_-]+)/) || rawDrive.match(/[?&]id=([a-zA-Z0-9_-]+)/);
            const folderId = match ? match[1] : (/^[a-zA-Z0-9_-]+$/.test(rawDrive) ? rawDrive : '');
            const { ok, result } = await API.callJson({
                action: 'save_album',
                album_name: document.getElementById('uNewAlbumName').value.trim(),
                folder_id: folderId,
                source_type: folderId ? 'drive' : 'upload',
                description: document.getElementById('uNewAlbumDesc').value.trim(),
                allow_save: document.getElementById('uNewAlbumAllowSave').checked
            });
            if (!ok || !result?.success) {
                Shell.showBanner('userCreateAlbumAlert', result?.message || 'Không thể tạo album.', 'error');
                return;
            }
            createModal.classList.remove('is-open');
            Shell.showBanner('myAlbumsAlert', 'Đã tạo album mới.', 'success');
            await loadMyAlbums();
        });

        async function openAlbumDetail(albumId) {
            const { ok, result } = await API.callJson({ action: 'load_album_detail', album_id: albumId });
            if (!ok || !result?.success) {
                Shell.showBanner('myAlbumsAlert', result?.message || 'Bạn không có quyền truy cập album này.', 'error');
                return;
            }
            const alb = result.album;
            const acc = result.permissions || {};
            const photos = result.photos || [];

            document.getElementById('uDetailAlbumId').value = String(alb.id);
            document.getElementById('uDetailTitle').textContent = alb.album_name;
            document.getElementById('uDetailEditName').value = alb.album_name || '';
            document.getElementById('uDetailEditDesc').value = alb.description || '';
            document.getElementById('uDetailEditForm').style.display = acc.edit ? 'grid' : 'none';
            document.getElementById('uDetailUploadBox').style.display = acc.upload ? 'flex' : 'none';

            const prefix = API.getAppBasePrefix();
            const pGrid = document.getElementById('uDetailPhotosGrid');
            pGrid.innerHTML = photos.length
                ? photos.map(p => `<div class="rbac-photo-card">
                    <img src="${Shell.escapeHtml(prefix + p.url)}" alt="${Shell.escapeHtml(p.file_name)}">
                    <div class="rbac-photo-meta">
                        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${Shell.escapeHtml(p.file_name)}</span>
                        <div style="display:flex;gap:.25rem;">
                            ${acc.download ? `<a class="rbac-btn rbac-btn-sm" href="${Shell.escapeHtml(prefix + p.download_url)}">Tải</a>` : ''}
                            ${(acc.delete || acc.edit) ? `<button class="rbac-btn rbac-btn-sm rbac-btn-danger" data-u-del-photo="${p.id}" type="button">×</button>` : ''}
                        </div>
                    </div>
                </div>`).join('')
                : '<p style="color:var(--muted);grid-column:1/-1;">Chưa có ảnh tải lên trong album này.</p>';
            Shell.showBanner('uDetailAlert', '');
            detailModal.classList.add('is-open');
        }

        document.getElementById('uDetailEditForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const aid = Number(document.getElementById('uDetailAlbumId').value);
            const { ok, result } = await API.callJson({
                action: 'update_album_info',
                album_id: aid,
                album_name: document.getElementById('uDetailEditName').value,
                description: document.getElementById('uDetailEditDesc').value
            });
            Shell.showBanner('uDetailAlert', result?.message || (ok ? 'Đã lưu.' : 'Không có quyền sửa.'), ok && result?.success ? 'success' : 'error');
            if (ok && result?.success) await loadMyAlbums();
        });

        document.getElementById('uDetailUploadBtn').addEventListener('click', async () => {
            const aid = Number(document.getElementById('uDetailAlbumId').value);
            const files = document.getElementById('uDetailUploadInput').files;
            if (!files || !files.length) {
                Shell.showBanner('uDetailAlert', 'Vui lòng chọn ít nhất 1 tệp ảnh.', 'error');
                return;
            }
            const { ok, result } = await API.uploadFiles('upload_album_photos', { album_id: aid }, files);
            if (!ok || !result?.success) {
                Shell.showBanner('uDetailAlert', result?.message || 'Tải ảnh thất bại.', 'error');
                return;
            }
            document.getElementById('uDetailUploadInput').value = '';
            Shell.showBanner('uDetailAlert', result.message || 'Đã tải ảnh lên.', 'success');
            await openAlbumDetail(aid);
            await loadMyAlbums();
        });

        document.getElementById('uDetailPhotosGrid').addEventListener('click', async (e) => {
            const delBtn = e.target.closest('[data-u-del-photo]');
            if (!delBtn) return;
            const aid = Number(document.getElementById('uDetailAlbumId').value);
            const pid = Number(delBtn.dataset.uDelPhoto);
            const { ok, result } = await API.callJson({ action: 'delete_uploaded_photo', photo_id: pid });
            if (ok && result?.success) {
                await openAlbumDetail(aid);
                await loadMyAlbums();
            } else {
                Shell.showBanner('uDetailAlert', result?.message || 'Không có quyền xóa ảnh.', 'error');
            }
        });

        gridEl.addEventListener('click', async (e) => {
            const openBtn = e.target.closest('[data-open-album]');
            if (openBtn) {
                await openAlbumDetail(Number(openBtn.dataset.openAlbum));
                return;
            }
            const delBtn = e.target.closest('[data-delete-album]');
            if (delBtn) {
                const aid = Number(delBtn.dataset.deleteAlbum);
                if (!global.confirm('Bạn có chắc muốn xóa album này?')) return;
                const { ok, result } = await API.callJson({ action: 'delete_album', album_id: aid });
                if (ok && result?.success) {
                    Shell.showBanner('myAlbumsAlert', 'Đã xóa album.', 'success');
                    await loadMyAlbums();
                } else {
                    Shell.showBanner('myAlbumsAlert', result?.message || 'Không thể xóa album.', 'error');
                }
            }
        });

        await loadMyAlbums();
    }

    async function initProfile() {
        const user = await Auth.ready();
        if (!user) return;
        Shell.renderShell(user, { activeKey: 'profile', pageTitle: 'Thông tin cá nhân & Bảo mật' });

        document.getElementById('profileRoleBadge').textContent = user.role === 'admin' ? 'ADMIN CHÍNH' : 'USER CON';
        document.getElementById('profileUsername').textContent = `@${user.username || '-'}`;
        document.getElementById('profileEmail').textContent = user.email || '';
        document.getElementById('profileLastLogin').textContent = Shell.formatDateTime(user.last_login_at);
        document.getElementById('profileNameInput').value = user.name || '';
        document.getElementById('profilePhoneInput').value = user.phone || '';

        document.getElementById('profilePermsList').innerHTML = Object.entries(Shell.PERM_LABELS).map(([k, label]) => {
            const granted = user.role === 'admin' || Boolean(user.permissions?.[k]);
            return `<span class="rbac-badge ${granted ? 'badge-active' : 'badge-locked'}">${granted ? '✓' : '✕'} ${Shell.escapeHtml(label)}</span>`;
        }).join(' ');

        document.getElementById('profileUpdateForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const { ok, result } = await API.callJson({
                action: 'update_profile',
                name: document.getElementById('profileNameInput').value.trim(),
                phone: document.getElementById('profilePhoneInput').value.trim()
            });
            Shell.showBanner('profileInfoAlert', result?.message || (ok ? 'Đã lưu.' : 'Lỗi.'), ok && result?.success ? 'success' : 'error');
        });

        document.getElementById('profilePasswordForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const oldPw = document.getElementById('pfOldPw').value;
            const newPw = document.getElementById('pfNewPw').value;
            const confirmPw = document.getElementById('pfConfirmPw').value;
            if (newPw !== confirmPw) {
                Shell.showBanner('profilePwAlert', 'Mật khẩu xác nhận không khớp.', 'error');
                return;
            }
            const { ok, result } = await API.callJson({
                action: 'change_password',
                old_password: oldPw,
                new_password: newPw,
                confirm_password: confirmPw
            });
            Shell.showBanner('profilePwAlert', result?.message || (ok ? 'Đổi mật khẩu thành công.' : 'Thất bại.'), ok && result?.success ? 'success' : 'error');
            if (ok && result?.success) e.currentTarget.reset();
        });

        const { ok, result } = await API.callJson({ action: 'load_my_activity' });
        if (ok && result?.success) {
            const logs = result.logs || [];
            document.getElementById('profileActivityBody').innerHTML = logs.length
                ? logs.map(l => `<tr>
                    <td>${Shell.escapeHtml(Shell.formatDateTime(l.created_at))}</td>
                    <td><code>${Shell.escapeHtml(l.action)}</code></td>
                    <td>${Shell.escapeHtml(l.details || '-')}</td>
                    <td><small style="font-family:var(--font-mono);color:var(--muted);">${Shell.escapeHtml(l.ip_address || '')}</small></td>
                </tr>`).join('')
                : '<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:1.2rem;">Chưa có hoạt động nào.</td></tr>';
        }
    }

    global.PhotoSelectUserPages = {
        initDashboard,
        initMyAlbums,
        initProfile
    };
})(window);
