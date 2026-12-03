(function initGlobalFooter() {
    if (document.readyState === 'complete') {
        mountGlobalFooter();
    } else {
        document.addEventListener('DOMContentLoaded', mountGlobalFooter, { once: true });
    }

    function mountGlobalFooter() {
        if (document.querySelector('.pf-global-footer')) return;

        const footer = document.createElement('footer');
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
        line.append(contact, ' ', copyright);
        footer.append(line);
        const shell = document.querySelector('.pf-shell-grid:has(> .pf-sidebar):has(> main)');
        (shell || document.body).append(footer);
    }
})();
