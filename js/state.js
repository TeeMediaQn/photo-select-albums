/**
 * Trạng thái dùng chung và các hàm tiện ích toàn cục cho Dashboard Album.
 */
(function initAppState(global) {
    const IMAGE_FILE_EXTENSION_RE = /\.(3fr|arw|avif|bay|bmp|braw|cap|cin|cr2|cr3|crw|dcr|dib|dng|erf|exr|fff|gif|heic|heif|heifs|heix|hif|iiq|jpeg|jpg|jpe|jp2|j2k|k25|kdc|mef|mos|mrw|nef|nrw|orf|pbm|pcx|pef|png|psd|raf|raw|rle|rw2|rwl|sr2|srf|srw|svg|tga|tif|tiff|webp|x3f)$/i;

    const state = {
        currentAlbums: [],
        currentShareAlbum: null,
        selectedAlbumId: '',
        viewerFiles: [],
        selectedViewerFiles: new Set(),
        viewerFilter: 'all',
        quickFilterSourceHandle: null,
        quickFilterDestinationHandle: null,
        viewerCategory: 'all',
        viewerSort: 'default',
        viewerLightboxFile: null,
        viewerLightboxIndex: -1,
        viewerAlbumComments: [],
        viewerTouchStartX: 0,
        viewerTouchStartY: 0,
        viewerZipDownloadCancelled: false,
        viewerZipDownloadController: null,
        dashboardChatConversationId: '',
        dashboardChatTypingTimer: null,
        dashboardNotifications: [],
        dashboardUser: null
    };

    function formatDate(value) {
        if (!value) return 'Chưa có thời gian';
        const normalized = String(value).includes('T')
            ? String(value)
            : `${String(value).replace(' ', 'T')}Z`;
        const date = new Date(normalized);
        if (Number.isNaN(date.getTime())) return value;
        return new Intl.DateTimeFormat('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        }).format(date);
    }

    let toastTimer = null;

    function hideMessage() {
        const statusElement = document.getElementById('status');
        if (!statusElement) return;
        global.clearTimeout(toastTimer);
        toastTimer = null;
        statusElement.classList.remove('is-visible');
    }

    function showMessage(message, isError = false, durationMs = 3000) {
        const statusElement = document.getElementById('status');
        if (!statusElement) return;
        const text = String(message || '').trim();
        if (!text) {
            hideMessage();
            return;
        }

        const isLoading = !isError && /^đang tải/i.test(text);
        const iconName = isError ? 'error' : (isLoading ? 'sync' : 'check_circle');

        if (!statusElement.querySelector('.pf-toast-text')) {
            statusElement.innerHTML = `
                <span class="pf-symbol pf-toast-icon" aria-hidden="true"></span>
                <span class="pf-toast-text"></span>
                <button class="pf-toast-close" type="button" aria-label="Đóng thông báo">×</button>
                <span class="pf-toast-progress" aria-hidden="true"></span>
            `;
            statusElement.querySelector('.pf-toast-close')?.addEventListener('click', hideMessage);
        }

        const iconEl = statusElement.querySelector('.pf-toast-icon');
        const textEl = statusElement.querySelector('.pf-toast-text');
        const progressEl = statusElement.querySelector('.pf-toast-progress');

        if (iconEl) iconEl.textContent = iconName;
        if (textEl) textEl.textContent = text;

        statusElement.className = `pf-toast${isError ? ' is-error' : isLoading ? ' is-loading' : ' is-success'}`;
        if (progressEl) {
            progressEl.style.animation = 'none';
            void progressEl.offsetWidth;
            progressEl.style.animation = durationMs > 0 ? `pfToastCountdown ${durationMs}ms linear forwards` : 'none';
        }

        void statusElement.offsetWidth;
        statusElement.classList.add('is-visible');

        global.clearTimeout(toastTimer);
        if (durationMs > 0) {
            toastTimer = global.setTimeout(() => {
                statusElement.classList.remove('is-visible');
            }, durationMs);
        }
    }

    function sanitizeFilename(value, fallback = 'album') {
        return String(value || fallback)
            .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
            .replace(/\s+/g, ' ')
            .trim() || fallback;
    }

    function isAcceptedImageFile(file) {
        const mimeType = String(file?.mimeType || '').toLowerCase();
        const fileName = String(file?.name || '').toLowerCase();
        if (mimeType.startsWith('image/')) return true;
        if (mimeType === 'application/octet-stream' || mimeType === 'image/x-raw' || mimeType === 'application/x-raw-image') return true;
        return IMAGE_FILE_EXTENSION_RE.test(fileName);
    }

    global.PhotoSelectApp = {
        state,
        IMAGE_FILE_EXTENSION_RE,
        formatDate,
        showMessage,
        sanitizeFilename,
        isAcceptedImageFile
    };
})(window);
