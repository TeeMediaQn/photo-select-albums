(function initGlobalFooter() {
    let pendingBrand = null;

    function applyFooterBrand(footer, brand) {
        if (!footer || !brand) return;
        const studioName = String(brand.name || '').trim();
        const studioPhone = String(brand.phone || '').trim();
        const year = new Date().getFullYear();
        const line = footer.querySelector('.pf-global-footer-line');
        if (!line) return;
        line.replaceChildren();

        if (studioPhone) {
            const contact = document.createElement('span');
            contact.className = 'pf-global-footer-contact';
            const sep = document.createElement('span');
            sep.setAttribute('aria-hidden', 'true');
            sep.textContent = '|';
            contact.append(`☎ ${studioPhone} `, sep);
            line.append(contact, ' ');
        }

        const copy = document.createElement('span');
        copy.className = 'pf-global-footer-copy';
        copy.textContent = studioName
            ? `© ${year} ${studioName} · Gallery ảnh trực tuyến.`
            : `© ${year} PicFlow Pro. Designed & Developed by Thông Trong. All Rights Reserved.`;
        line.append(copy);
    }

    function mountGlobalFooter() {
        let footer = document.querySelector('.pf-global-footer');
        if (!footer) {
            footer = document.createElement('footer');
            footer.className = 'pf-global-footer';

            const separator = document.createElement('span');
            separator.setAttribute('aria-hidden', 'true');
            separator.textContent = '|';

            const copyright = document.createElement('span');
            copyright.className = 'pf-global-footer-copy';
            copyright.textContent = `© ${new Date().getFullYear()} PicFlow Pro. Designed & Developed by Thông Trong. All Rights Reserved.`;

            const contact = document.createElement('span');
            contact.className = 'pf-global-footer-contact';
            contact.append('☎ 0386 038 930 ', separator);

            const line = document.createElement('span');
            line.className = 'pf-global-footer-line';
            line.append(contact, ' ', copyright);
            footer.append(line);
            const shell = document.querySelector('.pf-shell-grid:has(> .pf-sidebar):has(> main)');
            (shell || document.body).append(footer);
        }
        if (pendingBrand) {
            applyFooterBrand(footer, pendingBrand);
        }
    }

    window.PhotoSelectFooter = {
        setStudioBrand(brand) {
            pendingBrand = brand && typeof brand === 'object' ? { ...brand } : null;
            const footer = document.querySelector('.pf-global-footer');
            if (footer && pendingBrand) applyFooterBrand(footer, pendingBrand);
        }
    };

    if (document.readyState === 'complete') {
        mountGlobalFooter();
    } else {
        document.addEventListener('DOMContentLoaded', mountGlobalFooter, { once: true });
    }
})();
