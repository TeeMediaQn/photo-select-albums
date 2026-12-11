/**
 * Xuất danh sách .txt, tải ảnh chọn thành file .zip và lọc ảnh từ thư mục máy tính.
 */
(function initExportModule(global) {
    const { state, IMAGE_FILE_EXTENSION_RE, sanitizeFilename } = global.PhotoSelectApp;
    const API = global.PhotoSelectAPI;

    function getViewerExportFiles() {
        const query = document.getElementById('viewerSearch').value.trim().toLowerCase();
        const visibleFiles = state.viewerFiles.filter(file => {
            const matchesSearch = !query || String(file.name || '').toLowerCase().includes(query);
            const isSelected = state.selectedViewerFiles.has(String(file.id));
            const matchesFilter = state.viewerFilter === 'all' || (state.viewerFilter === 'selected' ? isSelected : !isSelected);
            const matchesCategory = state.viewerCategory === 'all' || file.category === state.viewerCategory;
            return matchesSearch && matchesFilter && matchesCategory;
        });
        const selected = visibleFiles.filter(file => state.selectedViewerFiles.has(String(file.id)));
        return selected.length ? selected : visibleFiles;
    }

    function getViewerExportDigitCounts() {
        return [...document.querySelectorAll('input[name="viewerExportDigits"]:checked')]
            .map(input => Number(input.value))
            .filter(count => [3, 4, 5, 6].includes(count))
            .sort((first, second) => first - second);
    }

    function getViewerExportSeparator() {
        const separator = document.getElementById('viewerExportSeparator').value;
        if (separator === 'custom') return document.getElementById('viewerExportCustomSeparator').value || ',';
        if (separator === '\\n') return '\n';
        if (separator === '\\t') return '\t';
        return separator;
    }

    function formatViewerExportFile(file, digitCounts) {
        const name = String(file.name || '');
        const digits = (name.match(/\d+/g) || []).join('');
        const codes = digits ? digitCounts.map(count => digits.slice(-count).padStart(count, '0')) : [];
        const codeText = codes.join('/');
        if (document.getElementById('viewerExportIncludeName').checked) {
            return codeText ? `${codeText}-${name}` : name;
        }
        return codeText;
    }

    function getViewerExportText() {
        const files = getViewerExportFiles();
        const digitCounts = getViewerExportDigitCounts();
        return files
            .map(file => formatViewerExportFile(file, digitCounts))
            .filter(Boolean)
            .join(getViewerExportSeparator());
    }

    function updateViewerExportPreview() {
        const preview = document.getElementById('viewerExportPreview');
        const files = getViewerExportFiles();
        const digitCounts = getViewerExportDigitCounts();
        if (!files.length) {
            preview.textContent = 'Không có ảnh nào để xuất.';
            return;
        }
        if (!digitCounts.length && !document.getElementById('viewerExportIncludeName').checked) {
            preview.textContent = 'Chọn ít nhất một độ dài mã số hoặc bật kèm tên file.';
            return;
        }
        const examples = files.slice(0, 3)
            .map(file => formatViewerExportFile(file, digitCounts))
            .filter(Boolean);
        const separator = getViewerExportSeparator();
        preview.textContent = examples.join(separator) || 'Ảnh đã chọn không có nội dung phù hợp.';
        if (files.length > examples.length) preview.textContent += `${separator}...`;
    }

    function openViewerExportDialog() {
        document.getElementById('viewerExportModal').classList.add('is-open');
        updateViewerExportPreview();
        document.getElementById('viewerExportCancel').focus();
    }

    function closeViewerExportDialog() {
        document.getElementById('viewerExportModal').classList.remove('is-open');
    }

    async function copyViewerExportText() {
        const albumViewerStatus = document.getElementById('albumViewerStatus');
        const text = getViewerExportText();
        if (!text) {
            albumViewerStatus.textContent = 'Hãy chọn ảnh và tùy chọn nội dung cần xuất.';
            return;
        }
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const textarea = document.createElement('textarea');
                textarea.value = text;
                textarea.style.position = 'fixed';
                textarea.style.opacity = '0';
                document.body.appendChild(textarea);
                textarea.select();
                document.execCommand('copy');
                textarea.remove();
            }
            albumViewerStatus.textContent = 'Đã copy danh sách ảnh.';
            closeViewerExportDialog();
        } catch {
            albumViewerStatus.textContent = 'Không thể copy danh sách ảnh.';
        }
    }

    function exportViewerText() {
        const albumViewerStatus = document.getElementById('albumViewerStatus');
        const albumViewerTitle = document.getElementById('albumViewerTitle');
        const text = getViewerExportText();
        if (!text) {
            albumViewerStatus.textContent = 'Hãy chọn ảnh và tùy chọn nội dung cần xuất.';
            return;
        }
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
        const safeAlbumName = sanitizeFilename(albumViewerTitle.textContent || state.selectedAlbumId, 'album');
        link.download = `${safeAlbumName}-danh-sach-anh.txt`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        global.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        closeViewerExportDialog();
    }

    let viewerZipSessionId = 0;
    let viewerZipInProgress = false;
    let viewerZipInBackground = false;
    let activeViewerZipBlobUrl = '';

    function isMobileViewportDevice() {
        return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    function formatZipBytes(bytes) {
        const num = Number(bytes || 0);
        if (!Number.isFinite(num) || num <= 0) return '';
        if (num >= 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB`;
        if (num >= 1024) return `${Math.round(num / 1024)} KB`;
        return `${num} B`;
    }

    function updateViewerZipProgress(percent, status, { openModal = false } = {}) {
        const progress = Math.max(0, Math.min(100, Math.round(percent)));
        const modal = document.getElementById('viewerZipProgressModal');
        const fill = document.getElementById('viewerZipProgressFill');
        const bar = document.getElementById('viewerZipProgressBar');
        const label = document.getElementById('viewerZipProgressStatus');
        const percentText = document.getElementById('viewerZipProgressPercent');
        const dockFill = document.getElementById('viewerZipDockFill');
        const dockStatus = document.getElementById('viewerZipDockStatus');

        if (openModal && modal && !viewerZipInBackground) {
            modal.classList.add('is-open');
        }
        if (fill) fill.style.width = `${progress}%`;
        if (bar) bar.setAttribute('aria-valuenow', String(progress));
        if (label) label.textContent = status || 'Đang xử lý...';
        if (percentText) percentText.textContent = `${progress}%`;
        if (dockFill) dockFill.style.width = `${progress}%`;
        if (dockStatus) dockStatus.textContent = `${progress}% · ${status || 'Đang xử lý...'}`;
    }

    function minimizeViewerZipProgress() {
        if (!viewerZipInProgress || isMobileViewportDevice()) return;
        viewerZipInBackground = true;
        document.getElementById('viewerZipProgressModal')?.classList.remove('is-open');
        const dock = document.getElementById('viewerZipBackgroundDock');
        if (dock) dock.hidden = false;
    }

    function expandViewerZipProgress() {
        viewerZipInBackground = false;
        const dock = document.getElementById('viewerZipBackgroundDock');
        if (dock) dock.hidden = true;
        document.getElementById('viewerZipProgressModal')?.classList.add('is-open');
    }

    function handleViewerZipDismiss() {
        if (viewerZipInProgress && !isMobileViewportDevice()) {
            minimizeViewerZipProgress();
            return;
        }
        closeViewerZipProgress();
    }

    function closeViewerZipProgress() {
        const wasRunning = viewerZipInProgress;
        viewerZipSessionId += 1;
        viewerZipInProgress = false;
        viewerZipInBackground = false;
        state.viewerZipDownloadCancelled = true;
        if (state.viewerZipDownloadController) {
            try { state.viewerZipDownloadController.abort(); } catch {}
            state.viewerZipDownloadController = null;
        }
        if (activeViewerZipBlobUrl) {
            try { URL.revokeObjectURL(activeViewerZipBlobUrl); } catch {}
            activeViewerZipBlobUrl = '';
        }
        const manualBtn = document.getElementById('viewerZipManualBtn');
        if (manualBtn) {
            manualBtn.hidden = true;
            manualBtn.href = '#';
        }
        const minBtn = document.getElementById('viewerZipMinimizeBtn');
        if (minBtn) minBtn.hidden = true;
        const cancelBtn = document.getElementById('viewerZipCancelBtn');
        if (cancelBtn) cancelBtn.textContent = 'Đóng';
        const dock = document.getElementById('viewerZipBackgroundDock');
        if (dock) dock.hidden = true;
        const modal = document.getElementById('viewerZipProgressModal');
        if (modal) modal.classList.remove('is-open');
        const button = document.getElementById('viewerDownloadBtn');
        if (button) button.disabled = false;
        if (wasRunning) {
            const albumViewerStatus = document.getElementById('albumViewerStatus');
            if (albumViewerStatus) albumViewerStatus.textContent = 'Đã hủy quá trình tải xuống.';
        }
    }

    global.addEventListener('beforeunload', event => {
        if (!viewerZipInProgress) return;
        event.preventDefault();
        event.returnValue = '';
    });

    function getUploadTimestamp(file) {
        const value = file?.createdTime || file?.uploadedAt || file?.modifiedTime || file?.created_at || file?.uploaded_at || null;
        const time = value ? new Date(value).getTime() : 0;
        return Number.isFinite(time) ? time : 0;
    }

    function sortFilesByUploadTime(files) {
        return [...files].sort((a, b) => {
            const aTime = getUploadTimestamp(a);
            const bTime = getUploadTimestamp(b);
            if (bTime !== aTime) return bTime - aTime;
            return String(a.name || '').localeCompare(String(b.name || ''));
        });
    }

    function getViewerFileDate(file) {
        const value = file?.createdTime || file?.modifiedTime || null;
        if (!value) return new Date();
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? new Date() : date;
    }

    async function downloadViewerSelection() {
        const albumViewerStatus = document.getElementById('albumViewerStatus');
        const albumViewerTitle = document.getElementById('albumViewerTitle');
        if (viewerZipInProgress) {
            expandViewerZipProgress();
            return;
        }
        const filesToDownload = sortFilesByUploadTime(
            state.viewerFiles.filter(file => state.selectedViewerFiles.has(String(file.id)))
        );

        if (!filesToDownload.length) {
            albumViewerStatus.textContent = 'Chưa có ảnh yêu thích để tải.';
            return;
        }

        const currentSession = ++viewerZipSessionId;
        const isDesktop = !isMobileViewportDevice();
        const button = document.getElementById('viewerDownloadBtn');
        const iconWrap = document.getElementById('viewerZipProgressIcon');
        const dockIcon = document.getElementById('viewerZipDockIcon');
        const dockTitle = document.getElementById('viewerZipDockTitle');
        const titleEl = document.getElementById('viewerZipProgressTitle');
        const noteEl = document.getElementById('viewerZipProgressNote');
        const minBtn = document.getElementById('viewerZipMinimizeBtn');
        const cancelBtn = document.getElementById('viewerZipCancelBtn');
        const manualBtn = document.getElementById('viewerZipManualBtn');
        const dock = document.getElementById('viewerZipBackgroundDock');

        if (activeViewerZipBlobUrl) {
            try { URL.revokeObjectURL(activeViewerZipBlobUrl); } catch {}
            activeViewerZipBlobUrl = '';
        }
        if (dock) dock.hidden = true;
        if (manualBtn) {
            manualBtn.hidden = true;
            manualBtn.href = '#';
        }
        if (minBtn) minBtn.hidden = !isDesktop;
        if (cancelBtn) cancelBtn.textContent = 'Hủy tải';
        if (iconWrap) {
            iconWrap.classList.remove('is-success', 'is-error');
            const sym = iconWrap.querySelector('.pf-symbol');
            if (sym) sym.textContent = 'folder_zip';
        }
        if (dockIcon) {
            dockIcon.classList.remove('is-success', 'is-error');
            const dSym = dockIcon.querySelector('.pf-symbol');
            if (dSym) dSym.textContent = 'folder_zip';
        }
        if (titleEl) titleEl.textContent = 'Đang đóng gói ảnh';
        if (dockTitle) dockTitle.textContent = `Đang nén ${filesToDownload.length} ảnh`;
        if (noteEl) {
            noteEl.textContent = isDesktop
                ? 'Ảnh gốc chất lượng cao sẽ được giữ nguyên trong file ZIP. Bạn có thể bấm "Thu nhỏ chạy nền" để tiếp tục quản lý album.'
                : 'Ảnh gốc chất lượng cao sẽ được đóng gói thành một file ZIP.';
        }

        button.disabled = true;
        viewerZipInProgress = true;
        viewerZipInBackground = false;
        state.viewerZipDownloadCancelled = false;
        state.viewerZipDownloadController = new AbortController();
        updateViewerZipProgress(0, 'Đang chuẩn bị đóng gói ảnh...', { openModal: true });
        albumViewerStatus.textContent = 'Đang đóng gói file ZIP...';

        let zipSucceeded = false;
        try {
            if (typeof global.JSZip !== 'function') {
                throw new Error('Thư viện ZIP chưa sẵn sàng. Vui lòng thử lại.');
            }

            const results = new Array(filesToDownload.length);
            let downloaded = 0;
            let nextIndex = 0;
            const concurrency = Math.min(isDesktop ? 4 : 2, filesToDownload.length);

            const downloadOneWithRetry = async file => {
                for (let attempt = 0; attempt < 3; attempt += 1) {
                    if (state.viewerZipDownloadCancelled || currentSession !== viewerZipSessionId) return null;
                    try {
                        const blob = await API.driveDownloadBlob(
                            file.id,
                            state.viewerZipDownloadController.signal,
                            file.name || ''
                        );
                        const blobType = String(blob.type || '').toLowerCase();
                        const fileName = String(file.name || '').toLowerCase();
                        const isAllowedRaw = IMAGE_FILE_EXTENSION_RE.test(fileName);
                        if (!blobType.startsWith('image/') && !isAllowedRaw && blobType !== 'application/octet-stream') {
                            throw new Error(`Google Drive không trả về file ảnh cho ${file.name || 'ảnh'}.`);
                        }
                        return blob;
                    } catch (err) {
                        if (err?.name === 'AbortError' || state.viewerZipDownloadCancelled) throw err;
                        const status = Number(err?.status || 0);
                        const nonRetryable = status === 404 || status === 403 || status === 401;
                        if (nonRetryable || attempt === 2) throw err;
                        await new Promise(resolve => global.setTimeout(resolve, 450 * (2 ** attempt)));
                    }
                }
                throw new Error(`Không thể tải ${file.name || 'ảnh'}.`);
            };

            const workers = Array.from({ length: concurrency }, async () => {
                while (true) {
                    if (state.viewerZipDownloadCancelled || currentSession !== viewerZipSessionId) return;
                    const idx = nextIndex++;
                    if (idx >= filesToDownload.length) return;
                    const file = filesToDownload[idx];
                    const blob = await downloadOneWithRetry(file);
                    if (!blob || state.viewerZipDownloadCancelled || currentSession !== viewerZipSessionId) return;
                    results[idx] = { file, blob };
                    downloaded += 1;
                    const progress = Math.round((downloaded / filesToDownload.length) * 80);
                    const statusMsg = `Đã tải ${downloaded}/${filesToDownload.length} ảnh gốc`;
                    updateViewerZipProgress(progress, statusMsg);
                    albumViewerStatus.textContent = statusMsg;
                }
            });

            await Promise.all(workers);
            if (state.viewerZipDownloadCancelled || currentSession !== viewerZipSessionId) return;

            const zip = new global.JSZip();
            const usedNames = new Set();
            results.forEach((item, idx) => {
                if (!item || !item.blob) return;
                const baseName = String(item.file?.name || `anh-${idx + 1}`).replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_');
                const dotIdx = baseName.lastIndexOf('.');
                const stem = dotIdx > 0 ? baseName.slice(0, dotIdx) : baseName;
                const ext = dotIdx > 0 ? baseName.slice(dotIdx) : '';
                let entryName = baseName;
                let suffix = 1;
                while (usedNames.has(entryName.toLocaleLowerCase())) {
                    entryName = `${stem}_${suffix}${ext}`;
                    suffix += 1;
                }
                usedNames.add(entryName.toLocaleLowerCase());
                zip.file(entryName, item.blob, { date: getViewerFileDate(item.file) });
            });

            updateViewerZipProgress(85, 'Đang tạo file ZIP...');
            const archive = await zip.generateAsync({ type: 'blob', mimeType: 'application/zip', compression: 'STORE' }, metadata => {
                updateViewerZipProgress(85 + Math.round(metadata.percent * 0.15), 'Đang hoàn tất file ZIP...');
            });
            if (state.viewerZipDownloadCancelled || currentSession !== viewerZipSessionId) return;

            const archiveName = `${sanitizeFilename(albumViewerTitle.textContent, 'album')}.zip`;
            const url = URL.createObjectURL(archive);
            activeViewerZipBlobUrl = url;
            const link = document.createElement('a');
            link.href = url;
            link.download = archiveName;
            link.rel = 'noopener';
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            global.setTimeout(() => link.remove(), 4000);

            zipSucceeded = true;
            viewerZipInProgress = false;
            if (minBtn) minBtn.hidden = true;
            if (cancelBtn) cancelBtn.textContent = 'Đóng';
            if (iconWrap) {
                iconWrap.classList.add('is-success');
                const sym = iconWrap.querySelector('.pf-symbol');
                if (sym) sym.textContent = 'check_circle';
            }
            if (dockIcon) {
                dockIcon.classList.add('is-success');
                const dSym = dockIcon.querySelector('.pf-symbol');
                if (dSym) dSym.textContent = 'check_circle';
            }
            if (titleEl) titleEl.textContent = 'Đóng gói hoàn tất';
            if (dockTitle) dockTitle.textContent = 'Đã tải xong ZIP';
            if (manualBtn) {
                manualBtn.href = url;
                manualBtn.download = archiveName;
                manualBtn.hidden = false;
            }
            const doneMsg = `Đã tải ${archiveName} (${formatZipBytes(archive.size) || `${filesToDownload.length} ảnh`})`;
            updateViewerZipProgress(100, doneMsg);
            albumViewerStatus.textContent = doneMsg;
        } catch (error) {
            if (error?.name === 'AbortError' && state.viewerZipDownloadCancelled) {
                albumViewerStatus.textContent = 'Đã hủy quá trình tải xuống.';
                return;
            }
            viewerZipInProgress = false;
            if (minBtn) minBtn.hidden = true;
            if (cancelBtn) cancelBtn.textContent = 'Đóng';
            if (iconWrap) {
                iconWrap.classList.add('is-error');
                const sym = iconWrap.querySelector('.pf-symbol');
                if (sym) sym.textContent = 'error';
            }
            if (dockIcon) {
                dockIcon.classList.add('is-error');
                const dSym = dockIcon.querySelector('.pf-symbol');
                if (dSym) dSym.textContent = 'error';
            }
            if (titleEl) titleEl.textContent = 'Không thể đóng gói ZIP';
            if (dockTitle) dockTitle.textContent = 'Lỗi đóng gói ZIP';
            albumViewerStatus.textContent = error.message || 'Không thể tải ảnh.';
            updateViewerZipProgress(0, error.message || 'Không thể tải ảnh.');
            if (viewerZipInBackground) {
                expandViewerZipProgress();
            }
        } finally {
            if (currentSession === viewerZipSessionId) {
                viewerZipInProgress = false;
                state.viewerZipDownloadController = null;
            }
            button.disabled = false;
            if (zipSucceeded) {
                const closeDelay = viewerZipInBackground ? 2800 : 1400;
                global.setTimeout(() => {
                    if (currentSession === viewerZipSessionId) {
                        closeViewerZipProgress();
                    }
                }, closeDelay);
            }
        }
    }

    function getQuickFilterEntries() {
        const LocalFilter = global.PhotoSelectLocalFilter;
        const textarea = document.getElementById('quickFilterTxtArea');
        if (textarea && LocalFilter) {
            return LocalFilter.parseTargetList(textarea.value);
        }
        return state.viewerFiles
            .filter(file => state.selectedViewerFiles.has(String(file.id)))
            .map(file => String(file.name || '').trim())
            .filter(Boolean);
    }

    function syncQuickFilterListCount() {
        const countEl = document.getElementById('quickFilterEntryCount');
        if (!countEl) return;
        const entries = getQuickFilterEntries();
        countEl.textContent = `${entries.length} ảnh`;
    }

    function toggleQuickFilterSubfolderMode() {
        const autoChecked = Boolean(document.getElementById('quickFilterAutoSubfolder')?.checked);
        const subRow = document.getElementById('quickFilterSubfolderRow');
        const customRow = document.getElementById('quickFilterCustomDestRow');
        if (subRow) subRow.hidden = !autoChecked;
        if (customRow) customRow.hidden = autoChecked;
    }

    function fillQuickFilterFromViewer() {
        const textarea = document.getElementById('quickFilterTxtArea');
        const txtNameEl = document.getElementById('quickFilterTxtName');
        const names = state.viewerFiles
            .filter(file => state.selectedViewerFiles.has(String(file.id)))
            .map(file => String(file.name || '').trim())
            .filter(Boolean);
        if (textarea) textarea.value = names.join('\n');
        if (txtNameEl) {
            txtNameEl.textContent = names.length ? `Đang dùng ${names.length} ảnh đã chọn trong album` : 'Chưa chọn file .txt';
        }
        syncQuickFilterListCount();
    }

    async function loadQuickFilterTxtFile(file) {
        if (!file) return;
        const text = await file.text();
        const textarea = document.getElementById('quickFilterTxtArea');
        const txtNameEl = document.getElementById('quickFilterTxtName');
        const subfolderInput = document.getElementById('quickFilterSubfolderName');
        if (textarea) textarea.value = text;
        if (txtNameEl) txtNameEl.textContent = file.name;
        if (subfolderInput && (!subfolderInput.value.trim() || subfolderInput.value.trim() === 'Anh_Da_Chon')) {
            const stem = String(file.name || '').replace(/\.[^.]+$/, '').replace(/-danh-sach-anh$/i, '');
            const suggested = global.PhotoSelectLocalFilter?.sanitizeFolderName(`${stem}_Da_Chon`, 'Anh_Da_Chon') || 'Anh_Da_Chon';
            subfolderInput.value = suggested;
        }
        syncQuickFilterListCount();
    }

    function openQuickFilter(options = {}) {
        const statusEl = document.getElementById('quickFilterStatus');
        const missingBox = document.getElementById('quickFilterMissingBox');
        const useSelectedBtn = document.getElementById('quickFilterUseSelectedBtn');
        const subfolderInput = document.getElementById('quickFilterSubfolderName');
        const selectedCount = state.selectedViewerFiles.size;

        if (useSelectedBtn) {
            useSelectedBtn.hidden = selectedCount === 0;
            useSelectedBtn.textContent = `❤️ Lấy từ ${selectedCount} ảnh đã chọn`;
        }
        if (options.preferViewerSelections && selectedCount > 0) {
            fillQuickFilterFromViewer();
            const viewerTitle = document.getElementById('albumViewerTitle')?.textContent?.trim();
            if (subfolderInput && viewerTitle && (!subfolderInput.value.trim() || subfolderInput.value.trim() === 'Anh_Da_Chon')) {
                subfolderInput.value = global.PhotoSelectLocalFilter?.sanitizeFolderName(`${viewerTitle}_Da_Chon`, 'Anh_Da_Chon') || 'Anh_Da_Chon';
            }
        } else {
            syncQuickFilterListCount();
        }

        if (missingBox) {
            missingBox.hidden = true;
            missingBox.innerHTML = '';
        }
        toggleQuickFilterSubfolderMode();
        if (statusEl) {
            statusEl.textContent = global.showDirectoryPicker
                ? ''
                : 'Trình duyệt hiện tại không hỗ trợ chọn thư mục. Hãy dùng Chrome hoặc Edge trên máy tính.';
            statusEl.classList.toggle('is-error', !global.showDirectoryPicker);
        }
        document.getElementById('quickFilterModal').classList.add('is-open');
    }

    async function chooseQuickFilterFolder(type) {
        if (!global.showDirectoryPicker) return;
        try {
            const autoSub = Boolean(document.getElementById('quickFilterAutoSubfolder')?.checked);
            const mode = type === 'destination' || autoSub ? 'readwrite' : 'read';
            const handle = await global.showDirectoryPicker({ mode });
            if (type === 'destination') state.quickFilterDestinationHandle = handle;
            else state.quickFilterSourceHandle = handle;
            document.getElementById(type === 'destination' ? 'quickFilterDestinationName' : 'quickFilterSourceName').textContent = handle.name;
        } catch {
            // Người dùng có thể đóng hộp thoại chọn thư mục.
        }
    }

    async function startQuickFilter() {
        const LocalFilter = global.PhotoSelectLocalFilter;
        const status = document.getElementById('quickFilterStatus');
        const missingBox = document.getElementById('quickFilterMissingBox');
        const startButton = document.getElementById('quickFilterStart');
        const entries = getQuickFilterEntries();

        if (!LocalFilter) {
            status.textContent = 'Không tìm thấy module lọc ảnh cục bộ.';
            status.classList.add('is-error');
            return;
        }
        if (!entries.length) {
            status.textContent = 'Vui lòng chọn file .txt hoặc dán danh sách tên ảnh cần lọc.';
            status.classList.add('is-error');
            return;
        }
        if (!state.quickFilterSourceHandle) {
            status.textContent = 'Vui lòng chọn thư mục chứa ảnh & RAW trong máy.';
            status.classList.add('is-error');
            return;
        }

        const createSubfolderInsideSource = Boolean(document.getElementById('quickFilterAutoSubfolder')?.checked);
        const subfolderName = document.getElementById('quickFilterSubfolderName')?.value || 'Anh_Da_Chon';
        const includeRaw = Boolean(document.getElementById('quickFilterIncludeRaw')?.checked);

        if (!createSubfolderInsideSource && !state.quickFilterDestinationHandle) {
            status.textContent = 'Vui lòng chọn thư mục lưu riêng hoặc bật tự động tạo thư mục con.';
            status.classList.add('is-error');
            return;
        }

        if (missingBox) {
            missingBox.hidden = true;
            missingBox.innerHTML = '';
        }
        status.classList.remove('is-error');
        startButton.disabled = true;

        try {
            const summary = await LocalFilter.runFilterAndCopy({
                entries,
                sourceHandle: state.quickFilterSourceHandle,
                destinationHandle: state.quickFilterDestinationHandle,
                createSubfolderInsideSource,
                subfolderName,
                includeRaw,
                onProgress: message => {
                    status.textContent = message;
                }
            });

            if (summary.cancelled) return;
            const rawInfo = includeRaw ? `, kèm ${summary.rawCount} file RAW` : '';
            const missingInfo = summary.missingEntries.length ? `, thiếu ${summary.missingEntries.length} mục` : '';
            status.textContent = `Hoàn tất! Khớp ${summary.matchedEntryCount}/${summary.totalEntries} mục → đã copy ${summary.copiedCount} file (${summary.primaryCount} ảnh${rawInfo}) vào "${summary.outputFolderLabel}"${missingInfo}.`;

            if ((summary.missingEntries.length || summary.copyErrors.length) && missingBox) {
                const lines = [
                    ...summary.missingEntries.map(item => `Không tìm thấy: ${item}`),
                    ...summary.copyErrors.map(item => `Lỗi copy: ${item}`)
                ];
                missingBox.innerHTML = '';
                const title = document.createElement('strong');
                title.textContent = `Chi tiết chưa khớp / lỗi (${lines.length}):`;
                const pre = document.createElement('pre');
                pre.textContent = lines.join('\n');
                missingBox.appendChild(title);
                missingBox.appendChild(pre);
                missingBox.hidden = false;
            }
        } catch (error) {
            status.textContent = error.message || 'Không thể lọc và copy ảnh.';
            status.classList.add('is-error');
        } finally {
            startButton.disabled = false;
        }
    }

    global.PhotoSelectExport = {
        updateViewerExportPreview,
        openViewerExportDialog,
        closeViewerExportDialog,
        copyViewerExportText,
        exportViewerText,
        closeViewerZipProgress,
        minimizeViewerZipProgress,
        expandViewerZipProgress,
        handleViewerZipDismiss,
        downloadViewerSelection,
        openQuickFilter,
        chooseQuickFilterFolder,
        loadQuickFilterTxtFile,
        syncQuickFilterListCount,
        toggleQuickFilterSubfolderMode,
        fillQuickFilterFromViewer,
        startQuickFilter
    };
})(window);
