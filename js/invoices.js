/**
 * TEEMEDIA — Hóa đơn in ảnh & Phiếu giao hàng
 * Luồng thao tác: Chọn sản phẩm đã thiết lập -> Nhập số lượng, đơn giá, ghi chú -> Kiểm tra tổng cộng -> Lưu phiếu.
 */
(function initInvoicesPage(global) {
    const API = global.PhotoSelectAPI;
    const state = global.PhotoSelectApp?.state || {};
    const Dialog = global.PhotoSelectDialog;
    if (!API) return;

    const DEFAULT_CATALOG = [
        { id: 'cat-1318', name: 'In ảnh ép lụa 13×18 cm', price: 15000, note: 'Ép lụa mịn' },
        { id: 'cat-1521', name: 'In ảnh ép lụa 15×21 cm', price: 25000, note: 'Ép lụa mịn' },
        { id: 'cat-go-2030', name: 'Ảnh ép gỗ 20×30 cm', price: 80000, note: 'Gỗ Laminate' },
        { id: 'cat-go-3045', name: 'Ảnh ép gỗ 30×45 cm', price: 180000, note: 'Gỗ Laminate' },
        { id: 'cat-cong-6090', name: 'Ảnh cổng Pha lê 60×90 cm', price: 950000, note: 'Tráng gương kèm khung' },
        { id: 'cat-pb-2535', name: 'Album Photobook 25×35 cm (20 trang)', price: 1800000, note: 'Mở phẳng bìa da' }
    ];

    const LOCAL_CATALOG_KEY = 'teemediaInvoiceCatalog_v1';

    const pageState = {
        activeId: null,
        saving: false,
        exporting: false,
        editorSnapshot: '',
        items: [],
        invoices: [],
        customers: [],
        catalog: [...DEFAULT_CATALOG]
    };

    const byId = id => document.getElementById(id);
    let invoiceRequest = payload => API.callJson(payload);
    let usesPreviewStorage = false;

    function usePreviewInvoiceStorage(user, response) {
        const result = response?.result;
        // The local preview server replies with an album fixture for unsupported actions.
        if (!['localhost', '127.0.0.1', '[::1]'].includes(global.location.hostname) ||
            !response?.ok || result?.success !== true || result.invoices !== undefined ||
            !Array.isArray(result.data) || !Array.isArray(result.albums)) return false;

        const key = `photoSelectInvoicePreview:${JSON.stringify([user.role, user.id, user.email])}`;
        invoiceRequest = async ({ action, invoice, id, catalog }) => {
            try {
                const storage = JSON.parse(localStorage.getItem(key) || '{"invoices":[]}');
                if (action === 'invoices_list') return { ok: true, result: { invoices: storage.invoices } };
                if (action === 'invoice_catalog_load') return { ok: true, result: { catalog: storage.catalog } };
                if (action === 'invoices_save') {
                    const index = storage.invoices.findIndex(entry => entry.id === invoice.id);
                    if (invoice.id && index < 0) {
                        return { ok: false, result: { message: 'Phiếu không còn trong danh sách.' } };
                    }
                    invoice = { ...invoice, id: invoice.id || global.crypto.randomUUID() };
                    if (index < 0) storage.invoices.unshift(invoice);
                    else storage.invoices[index] = invoice;
                } else if (action === 'invoices_delete') {
                    storage.invoices = storage.invoices.filter(entry => entry.id !== id);
                } else if (action === 'invoice_catalog_save') {
                    storage.catalog = catalog;
                } else {
                    return { ok: false, result: { message: 'Thao tác hóa đơn không hợp lệ.' } };
                }
                localStorage.setItem(key, JSON.stringify(storage));
                return { ok: true, result: { success: true, invoice, local: true } };
            } catch {
                return { ok: false, result: { message: 'Trình duyệt không truy cập được dữ liệu phiếu trên máy này.' } };
            }
        };
        byId('invoiceStorageNotice').hidden = false;
        return true;
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function formatAmount(value) {
        return Number(value || 0).toLocaleString('vi-VN');
    }

    function formatMoney(value) {
        return `${formatAmount(value)} ₫`;
    }

    function formatDateVi(iso) {
        if (!iso) return '—';
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
        return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso);
    }

    function computeDefaultInvoiceNumber() {
        const now = new Date();
        const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
        const hms = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
        return `HD-${ymd}-${hms}`;
    }

    function hasProductName(item) {
        return Boolean(String(item.name || '').trim());
    }

    function getLineTotal(item) {
        const qty = Number(item.qty);
        const price = Number(item.price);
        return hasProductName(item) && Number.isInteger(qty) && qty > 0 && Number.isFinite(price) && price >= 0
            ? qty * price
            : 0;
    }

    function getGrandTotal(items = pageState.items) {
        return items.reduce((sum, item) => sum + getLineTotal(item), 0);
    }

    function findCatalogItemByName(name) {
        const key = String(name || '').trim().toLowerCase();
        if (!key) return null;
        return pageState.catalog.find(c => String(c.name || '').trim().toLowerCase() === key) || null;
    }

    function normalizeRowItem(raw = {}) {
        const name = String(raw.name || '');
        const matched = findCatalogItemByName(name);
        const explicitMode = raw.mode === 'manual' || raw.mode === 'preset' ? raw.mode : '';
        const mode = explicitMode || (name && !matched ? 'manual' : 'preset');
        return {
            mode,
            name,
            qty: raw.qty === '' ? '' : Math.max(1, Number(raw.qty) || 1),
            price: raw.price === '' ? '' : Math.max(0, Number(raw.price) || 0),
            note: String(raw.note || raw.spec || '')
        };
    }

    async function persistCatalog(statusText = '') {
        if (!usesPreviewStorage) {
            try {
                if (!API.isCloudAlbumMode()) localStorage.setItem(LOCAL_CATALOG_KEY, JSON.stringify(pageState.catalog));
            } catch {}
        }
        try {
            const response = await invoiceRequest({
                action: 'invoice_catalog_save',
                catalog: pageState.catalog
            });
            if (!response.ok || !response.result.success) throw new Error(response.result.message || 'Không thể lưu danh mục.');
            if (statusText) {
                const el = byId('catalogStatusMsg');
                if (el) el.textContent = statusText;
            }
        } catch (error) {
            const status = byId('catalogStatusMsg');
            if (status) status.textContent = error.message || 'Không thể lưu danh mục.';
        }
    }

    function renderCatalogList() {
        const listEl = byId('catalogItemsList');
        if (!listEl) return;
        listEl.replaceChildren();
        if (!pageState.catalog.length) {
            listEl.innerHTML = '<div style="color:var(--muted);font-size:.82rem;">Chưa có sản phẩm nào. Thêm sản phẩm ở hàng trên để dùng nhanh khi lập hóa đơn.</div>';
            return;
        }
        pageState.catalog.forEach((cat, idx) => {
            const row = document.createElement('div');
            row.className = 'catalog-item-row';
            row.innerHTML = `
                <input type="text" data-cat-field="name" value="${escapeHtml(cat.name)}" placeholder="Tên sản phẩm">
                <input type="number" min="0" step="1000" data-cat-field="price" value="${Number(cat.price) || 0}" placeholder="Đơn giá">
                <input type="text" data-cat-field="note" value="${escapeHtml(cat.note || '')}" placeholder="Ghi chú">
                <button type="button" class="inv-delete-row-btn" title="Xóa sản phẩm khỏi danh mục" aria-label="Xóa sản phẩm khỏi danh mục">Xóa</button>
            `;
            row.querySelectorAll('input').forEach(inp => {
                inp.addEventListener('change', () => {
                    const field = inp.dataset.catField;
                    pageState.catalog[idx][field] = field === 'price'
                        ? Math.max(0, Number(inp.value) || 0)
                        : inp.value.trim();
                    renderCatalogList();
                    renderItemsTable();
                    persistCatalog('✅ Đã cập nhật danh mục sản phẩm.');
                });
            });
            row.querySelector('.inv-delete-row-btn').addEventListener('click', () => {
                pageState.catalog.splice(idx, 1);
                renderCatalogList();
                renderItemsTable();
                persistCatalog('🗑️ Đã xóa sản phẩm khỏi danh mục.');
            });
            listEl.appendChild(row);
        });
    }

    function addCatalogProduct() {
        const nameEl = byId('newCatName');
        const priceEl = byId('newCatPrice');
        const noteEl = byId('newCatNote');
        const name = String(nameEl?.value || '').trim();
        const price = Math.max(0, Number(priceEl?.value) || 0);
        const note = String(noteEl?.value || '').trim();
        if (!name) {
            byId('catalogStatusMsg').textContent = '⚠️ Vui lòng nhập tên sản phẩm.';
            nameEl?.focus();
            return;
        }
        pageState.catalog.push({
            id: `cat-${Date.now().toString(36)}`,
            name,
            price,
            note
        });
        if (nameEl) nameEl.value = '';
        if (priceEl) priceEl.value = '';
        if (noteEl) noteEl.value = '';
        renderCatalogList();
        renderItemsTable();
        persistCatalog(`✅ Đã thêm "${name}" (${formatMoney(price)}) vào danh mục.`);
    }

    function setRowFieldError(cellEl, inputEl, message) {
        if (!cellEl) return;
        let errEl = cellEl.querySelector('.inv-field-error');
        if (!message) {
            if (errEl) errEl.remove();
            inputEl?.classList.remove('is-invalid');
            inputEl?.removeAttribute('aria-invalid');
            return;
        }
        if (!errEl) {
            errEl = document.createElement('div');
            errEl.className = 'inv-field-error';
            cellEl.appendChild(errEl);
        }
        errEl.textContent = message;
        inputEl?.classList.add('is-invalid');
        inputEl?.setAttribute('aria-invalid', 'true');
    }

    function validateClientNameField() {
        const input = byId('invClientName');
        const err = byId('invClientNameError');
        if (!input || !err) return true;
        const ok = input.value.trim().length > 0;
        input.classList.toggle('is-invalid', !ok);
        input.setAttribute('aria-invalid', String(!ok));
        err.hidden = ok;
        err.textContent = ok ? '' : 'Vui lòng nhập tên khách hàng.';
        return ok;
    }

    function validateRowData(item) {
        const errors = { name: '', qty: '', price: '' };
        if (!hasProductName(item)) {
            errors.name = item.mode === 'manual'
                ? 'Vui lòng nhập tên sản phẩm.'
                : 'Vui lòng chọn sản phẩm.';
        }
        const qtyVal = Number(item.qty);
        if (item.qty === '' || !Number.isFinite(qtyVal) || qtyVal < 1 || !Number.isInteger(qtyVal)) {
            errors.qty = 'Số lượng phải là số nguyên >= 1.';
        }
        const priceVal = Number(item.price);
        if (item.price === '' || !Number.isFinite(priceVal) || priceVal < 0) {
            errors.price = 'Đơn giá phải >= 0.';
        }
        return errors;
    }

    function validateAllFields() {
        let firstInvalidEl = null;
        let isValid = validateClientNameField();
        if (!isValid) firstInvalidEl = byId('invClientName');

        const rows = [...document.querySelectorAll('#invItemsBody tr.inv-item-row')];
        if (!pageState.items.length) {
            setStatusBanner('Vui lòng thêm ít nhất một sản phẩm.', 'is-error');
            (firstInvalidEl || byId('addProductRowBtn'))?.focus();
            return false;
        }

        pageState.items.forEach((item, idx) => {
            const tr = rows[idx];
            if (!tr) return;
            const errs = validateRowData(item);
            const prodCell = tr.querySelector('.inv-col-product');
            const prodCtrl = prodCell?.querySelector('.inv-product-select, .inv-product-input');
            const qtyCell = tr.querySelector('.inv-col-qty');
            const qtyInput = qtyCell?.querySelector('input');
            const priceCell = tr.querySelector('.inv-col-price');
            const priceInput = priceCell?.querySelector('input');

            setRowFieldError(prodCell, prodCtrl, errs.name);
            setRowFieldError(qtyCell, qtyInput, errs.qty);
            setRowFieldError(priceCell, priceInput, errs.price);

            if (errs.name || errs.qty || errs.price) {
                isValid = false;
                if (!firstInvalidEl) {
                    firstInvalidEl = (errs.name && prodCtrl) || (errs.qty && qtyInput) || (errs.price && priceInput) || null;
                }
            }
        });

        if (!isValid && firstInvalidEl) {
            firstInvalidEl.focus();
            firstInvalidEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return isValid;
    }

    function setStatusBanner(message, variant = '') {
        const el = byId('invoiceStatusMsg');
        if (!el) return;
        el.textContent = message || '';
        el.className = `inv-status-banner${variant ? ` ${variant}` : ''}`;
    }

    function renderItemsTable() {
        const tbody = byId('invItemsBody');
        const emptyBox = byId('invEmptyProducts');
        if (!tbody) return;

        tbody.replaceChildren();
        if (!pageState.items.length) {
            if (emptyBox) emptyBox.hidden = false;
            updateTotalsAndPreview();
            return;
        }
        if (emptyBox) emptyBox.hidden = true;

        pageState.items.forEach((item, idx) => {
            const tr = document.createElement('tr');
            tr.className = 'inv-item-row';
            const isManual = item.mode === 'manual';
            const savedProductOption = !isManual && hasProductName(item) && !findCatalogItemByName(item.name)
                ? `<option value="__stored__" selected>${escapeHtml(item.name)}</option>`
                : '';
            const catalogOptions = pageState.catalog.map((cat, catIdx) => {
                const selected = String(cat.name || '').trim().toLowerCase() === String(item.name || '').trim().toLowerCase();
                return `<option value="cat:${catIdx}" ${selected ? 'selected' : ''}>${escapeHtml(cat.name)} — ${formatMoney(cat.price)}</option>`;
            }).join('');

            const productControlHtml = isManual
                ? `
                    <textarea class="inv-product-input" rows="1" data-field="name" aria-label="Tên sản phẩm dòng ${idx + 1}" placeholder="Nhập tên sản phẩm...">${escapeHtml(item.name)}</textarea>
                    <button type="button" class="inv-switch-mode-btn">Chọn từ danh mục</button>
                `
                : `
                    <select class="inv-product-select" aria-label="Chọn sản phẩm cho dòng ${idx + 1}">
                        <option value="">Chọn sản phẩm…</option>
                        ${savedProductOption}
                        ${catalogOptions}
                        <option value="__custom__">＋ Tạo sản phẩm mới / Nhập thủ công...</option>
                    </select>
                `;

            tr.innerHTML = `
                <td class="is-center inv-col-stt">
                    <span class="inv-stt-pill">${idx + 1}</span>
                </td>
                <td class="inv-col-product">
                    <div class="inv-product-control">${productControlHtml}</div>
                </td>
                <td class="is-center inv-col-qty">
                    <input type="number" inputmode="numeric" min="1" step="1" data-field="qty" value="${item.qty === '' ? '' : Number(item.qty) || 1}" aria-label="Số lượng dòng ${idx + 1}">
                </td>
                <td class="is-num inv-col-price">
                    <input type="number" inputmode="decimal" min="0" step="any" data-field="price" value="${item.price === '' ? '' : Number(item.price) || 0}" aria-label="Đơn giá dòng ${idx + 1}">
                </td>
                <td class="is-num inv-col-total">
                    <span class="inv-line-total">${hasProductName(item) ? formatMoney(getLineTotal(item)) : '—'}</span>
                </td>
                <td class="inv-col-note">
                    <input type="text" data-field="note" value="${escapeHtml(item.note || '')}" placeholder="Ghi chú..." aria-label="Ghi chú dòng ${idx + 1}">
                </td>
                <td class="is-center inv-col-action">
                    <button type="button" class="inv-delete-row-btn" title="Xóa sản phẩm" aria-label="Xóa sản phẩm dòng ${idx + 1}">Xóa</button>
                </td>
            `;

            const prodCell = tr.querySelector('.inv-col-product');
            const qtyCell = tr.querySelector('.inv-col-qty');
            const priceCell = tr.querySelector('.inv-col-price');
            const qtyInput = qtyCell.querySelector('input');
            const priceInput = priceCell.querySelector('input');
            const noteInput = tr.querySelector('[data-field="note"]');
            const lineEl = tr.querySelector('.inv-line-total');

            const refreshRowTotal = () => {
                lineEl.textContent = hasProductName(item) ? formatMoney(getLineTotal(item)) : '—';
                updateTotalsAndPreview();
            };

            if (isManual) {
                const nameInput = tr.querySelector('.inv-product-input');
                const switchBtn = tr.querySelector('.inv-switch-mode-btn');
                nameInput.addEventListener('input', () => {
                    pageState.items[idx].name = nameInput.value;
                    const errs = validateRowData(pageState.items[idx]);
                    setRowFieldError(prodCell, nameInput, errs.name);
                    refreshRowTotal();
                });
                switchBtn?.addEventListener('click', () => {
                    pageState.items[idx].mode = 'preset';
                    if (!findCatalogItemByName(pageState.items[idx].name)) {
                        pageState.items[idx].name = '';
                        pageState.items[idx].price = 0;
                    }
                    renderItemsTable();
                });
            } else {
                const catSelect = tr.querySelector('.inv-product-select');
                catSelect.addEventListener('change', () => {
                    const val = catSelect.value;
                    if (val === '__stored__') return;
                    if (val === '__custom__') {
                        pageState.items[idx].mode = 'manual';
                        pageState.items[idx].name = '';
                        renderItemsTable();
                        const newInput = byId('invItemsBody')?.querySelectorAll('tr.inv-item-row')?.[idx]?.querySelector('.inv-product-input');
                        newInput?.focus();
                        return;
                    }
                    if (!val.startsWith('cat:')) {
                        pageState.items[idx].name = '';
                        pageState.items[idx].price = 0;
                        priceInput.value = '0';
                        setRowFieldError(prodCell, catSelect, 'Vui lòng chọn sản phẩm.');
                        refreshRowTotal();
                        return;
                    }
                    const picked = pageState.catalog[Number(val.slice(4))];
                    if (!picked) return;
                    pageState.items[idx].mode = 'preset';
                    pageState.items[idx].name = picked.name;
                    pageState.items[idx].price = Number(picked.price) || 0;
                    if (!String(pageState.items[idx].note || '').trim() && picked.note) {
                        pageState.items[idx].note = picked.note;
                        noteInput.value = picked.note;
                    }
                    priceInput.value = String(pageState.items[idx].price);
                    setRowFieldError(prodCell, catSelect, '');
                    setRowFieldError(priceCell, priceInput, '');
                    refreshRowTotal();
                });
            }

            qtyInput.addEventListener('input', () => {
                pageState.items[idx].qty = qtyInput.value === '' ? '' : Number(qtyInput.value);
                const errs = validateRowData(pageState.items[idx]);
                setRowFieldError(qtyCell, qtyInput, errs.qty);
                refreshRowTotal();
            });
            priceInput.addEventListener('input', () => {
                pageState.items[idx].price = priceInput.value === '' ? '' : Number(priceInput.value);
                const errs = validateRowData(pageState.items[idx]);
                setRowFieldError(priceCell, priceInput, errs.price);
                refreshRowTotal();
            });
            noteInput.addEventListener('input', () => {
                pageState.items[idx].note = noteInput.value;
                updateTotalsAndPreview();
            });
            tr.querySelector('.inv-delete-row-btn').addEventListener('click', () => {
                pageState.items.splice(idx, 1);
                renderItemsTable();
            });
            tbody.appendChild(tr);
        });

        updateTotalsAndPreview();
    }

    function updateTotalsAndPreview() {
        const grandTotal = getGrandTotal();
        const formTotalEl = byId('formGrandTotalText');
        if (formTotalEl) formTotalEl.textContent = formatMoney(grandTotal);

        const sheet = byId('invoicePreviewSheet');
        if (!sheet) return;

        const studioName = byId('invStudioName').value.trim() || 'PicflowPro Studio';
        const studioAddress = byId('invStudioAddress').value.trim() || '12 Nguyễn Huệ, Quận 1, TP.HCM';
        const studioPhone = byId('invStudioPhone').value.trim() || '0901234567';
        const studioEmail = byId('invStudioEmail')?.value.trim() || 'contact@picflowpro.com';
        const invNumber = byId('invNumber').value.trim() || computeDefaultInvoiceNumber();
        const issueDate = formatDateVi(byId('invIssueDate').value);

        const clientName = byId('invClientName').value.trim() || '—';
        const clientPhone = byId('invClientPhone').value.trim() || '—';
        const clientAddress = byId('invClientAddress').value.trim() || '—';

        const products = pageState.items.filter(hasProductName);
        const rowsHtml = products.length
            ? products.map((item, i) => `
                <tr>
                    <td class="sheet-wide">${i + 1}</td>
                    <td>
                        <span class="sheet-compact sheet-item-number">${i + 1}.</span>
                        <strong>${escapeHtml(item.name.trim())}</strong>
                        ${item.note ? `<small class="sheet-compact sheet-inline-note">${escapeHtml(item.note)}</small>` : ''}
                    </td>
                    <td class="sheet-amount">${Number(item.qty) || 0}</td>
                    <td class="sheet-amount">${formatAmount(item.price)}<span class="sheet-line-currency"> ₫</span></td>
                    <td class="sheet-amount">${formatAmount(getLineTotal(item))}<span class="sheet-line-currency"> ₫</span></td>
                    <td class="sheet-wide">${escapeHtml(item.note || '')}</td>
                </tr>
            `).join('')
            : `<tr class="sheet-empty">
                    <td class="sheet-wide" colspan="6">Chưa có sản phẩm nào.</td>
                    <td class="sheet-compact" colspan="4">Chưa có sản phẩm nào.</td>
                </tr>`;

        const studioLogo = String(state.dashboardUser?.logo || state.dashboardUser?.avatar || '').trim() || 'photowedding/logo/picflowpro-monogram.svg';
        sheet.innerHTML = `
            <div class="sheet-head">
                <div class="sheet-brand">
                    <img src="${escapeHtml(studioLogo)}" alt="" style="object-fit:${state.dashboardUser?.logo ? 'cover' : 'contain'};">
                    <div>
                        <h2>${escapeHtml(studioName)}</h2>
                        <div class="sheet-studio-meta">
                            <div>Địa chỉ: <strong>${escapeHtml(studioAddress)}</strong></div>
                            <div>SĐT: <strong>${escapeHtml(studioPhone)}</strong></div>
                            <div>Email: <strong>${escapeHtml(studioEmail)}</strong></div>
                        </div>
                    </div>
                </div>
                <div class="sheet-doc-meta">
                    <span class="sheet-doc-type">PHIẾU GIAO HÀNG</span>
                    <div class="sheet-doc-no">Số hóa đơn: <strong>${escapeHtml(invNumber)}</strong></div>
                    <div class="sheet-doc-no">Ngày in phiếu: <strong>${escapeHtml(issueDate)}</strong></div>
                </div>
            </div>

            <div class="sheet-customer-box">
                <h4>Thông tin khách hàng</h4>
                <div>Tên khách hàng: <strong>${escapeHtml(clientName)}</strong></div>
                <div>Số điện thoại: <strong>${escapeHtml(clientPhone)}</strong></div>
                <div>Địa chỉ: <strong>${escapeHtml(clientAddress)}</strong></div>
            </div>

            <table class="sheet-table">
                <colgroup>
                    <col class="sheet-index-col sheet-wide"><col><col class="sheet-qty-col">
                    <col class="sheet-price-col"><col class="sheet-total-col"><col class="sheet-note-col sheet-wide">
                </colgroup>
                <thead>
                    <tr>
                        <th scope="col" class="sheet-wide">STT</th>
                        <th scope="col">Sản phẩm</th>
                        <th scope="col" class="sheet-amount" aria-label="Số lượng">
                            <span class="sheet-wide">Số lượng</span><span class="sheet-compact">SL</span>
                        </th>
                        <th scope="col" class="sheet-amount">Đơn giá</th>
                        <th scope="col" class="sheet-amount">Thành tiền</th>
                        <th scope="col" class="sheet-wide">Ghi chú</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
                <tfoot>
                    <tr class="sheet-wide">
                        <td colspan="3">Tổng cộng</td>
                        <td colspan="3" class="sheet-amount">${formatMoney(grandTotal)}</td>
                    </tr>
                    <tr class="sheet-compact">
                        <td colspan="2">Tổng cộng</td>
                        <td colspan="2" class="sheet-amount">${formatMoney(grandTotal)}</td>
                    </tr>
                </tfoot>
            </table>
        `;
    }

    function collectInvoicePayload() {
        return {
            id: pageState.activeId || undefined,
            invoiceNumber: byId('invNumber').value.trim(),
            issueDate: byId('invIssueDate').value,
            studioName: byId('invStudioName').value.trim() || 'PicflowPro Studio',
            studioAddress: byId('invStudioAddress').value.trim() || '12 Nguyễn Huệ, Quận 1, TP.HCM',
            studioPhone: byId('invStudioPhone').value.trim() || '0901234567',
            studioEmail: byId('invStudioEmail')?.value.trim() || 'contact@picflowpro.com',
            clientName: byId('invClientName').value.trim(),
            clientPhone: byId('invClientPhone').value.trim(),
            clientAddress: byId('invClientAddress').value.trim(),
            items: pageState.items.map(i => ({
                mode: i.mode || 'preset',
                name: String(i.name || '').trim(),
                qty: Math.max(1, Number(i.qty) || 1),
                price: Math.max(0, Number(i.price) || 0),
                note: String(i.note || '').trim()
            }))
        };
    }

    function loadInvoiceIntoForm(inv) {
        pageState.activeId = inv?.id || null;
        byId('invNumber').value = inv?.invoiceNumber || computeDefaultInvoiceNumber();
        const todayIso = new Date().toISOString().slice(0, 10);
        byId('invIssueDate').value = inv?.issueDate || todayIso;
        byId('invStudioName').value = inv?.studioName || state.dashboardUser?.name || 'PicflowPro Studio';
        byId('invStudioAddress').value = inv?.studioAddress || '12 Nguyễn Huệ, Quận 1, TP.HCM';
        byId('invStudioPhone').value = inv?.studioPhone || state.dashboardUser?.phone || '0901234567';
        if (byId('invStudioEmail')) byId('invStudioEmail').value = inv?.studioEmail || state.dashboardUser?.email || 'contact@picflowpro.com';
        byId('invClientName').value = inv?.clientName || '';
        byId('invClientPhone').value = inv?.clientPhone || '';
        byId('invClientAddress').value = inv?.clientAddress || '';
        byId('invCustomerPicker').value = '';

        pageState.items = Array.isArray(inv?.items) ? inv.items.map(normalizeRowItem) : [];

        byId('deleteCurrentInvoiceBtn').hidden = !pageState.activeId;
        byId('invoiceDetailHeading').textContent = inv?.id
            ? inv.invoiceNumber || 'Chi tiết phiếu'
            : 'Tạo phiếu';
        renderItemsTable();
        pageState.editorSnapshot = JSON.stringify(collectInvoicePayload());
    }

    function showInvoiceView(invoice) {
        loadInvoiceIntoForm(invoice);
        setStatusBanner('');
        byId('invoiceListView').hidden = true;
        byId('invoiceDetailView').hidden = false;
        global.scrollTo(0, 0);
        byId('invoiceDetailHeading').focus({ preventScroll: true });
    }

    function showInvoiceList() {
        byId('invoiceDetailView').hidden = true;
        byId('invoiceListView').hidden = false;
        renderSavedInvoices();
        global.scrollTo(0, 0);
        byId('invoiceListHeading').focus({ preventScroll: true });
    }

    function renderSavedInvoices() {
        const listEl = byId('savedInvoicesList');
        const countEl = byId('savedInvoicesCount');
        if (!listEl) return;
        if (countEl) countEl.textContent = `${pageState.invoices.length} phiếu`;
        if (!pageState.invoices.length) {
            listEl.innerHTML = '<tr><td colspan="4" class="inv-saved-empty">Chưa có phiếu giao hàng nào.</td></tr>';
            return;
        }
        listEl.replaceChildren();
        pageState.invoices.forEach(inv => {
            const total = getGrandTotal(inv.items || []);
            const row = document.createElement('tr');
            row.className = 'inv-saved-item';
            row.innerHTML = `
                <td><button type="button" class="inv-open-link">${escapeHtml(inv.invoiceNumber || 'Mở phiếu')}</button></td>
                <td>${escapeHtml(inv.clientName || '—')}</td>
                <td>${escapeHtml(formatDateVi(inv.issueDate))}</td>
                <td class="inv-saved-money">${formatMoney(total)}</td>
            `;
            row.addEventListener('click', () => showInvoiceView(inv));
            listEl.appendChild(row);
        });
    }

    async function resolveSavedInvoice(result, payload) {
        if (result.invoice?.id) return result.invoice;

        const response = await invoiceRequest({ action: 'invoices_list' }).catch(() => null);
        const invoices = response?.result?.invoices;
        if (response?.ok && Array.isArray(invoices)) {
            const knownIds = new Set(pageState.invoices.map(invoice => String(invoice.id)));
            const { id, items, ...details } = payload;
            const matches = invoices.filter(invoice => {
                if (!invoice?.id || (id ? String(invoice.id) !== String(id) : knownIds.has(String(invoice.id)))) return false;
                if (!Object.entries(details).every(([key, value]) => invoice[key] === value)) return false;
                return Array.isArray(invoice.items) && invoice.items.length === items.length &&
                    items.every((item, index) => Object.entries(item).every(([key, value]) => invoice.items[index]?.[key] === value));
            });
            pageState.invoices = invoices;
            if (matches.length === 1) return matches[0];
            renderSavedInvoices();
        }
        throw new Error('Chưa xác nhận được phiếu đã lưu. Hãy kiểm tra danh sách phiếu trước khi lưu lại.');
    }

    async function saveInvoice(event) {
        if (event) event.preventDefault();
        if (pageState.saving) return;

        if (!validateAllFields()) {
            if (pageState.items.length) {
                setStatusBanner('⚠️ Vui lòng kiểm tra lại các trường báo đỏ bên trên trước khi lưu.', 'is-error');
            }
            return;
        }

        pageState.saving = true;
        const saveBtns = [byId('saveInvoiceBtn'), byId('saveInvoiceTopBtn')].filter(Boolean);
        saveBtns.forEach(btn => {
            btn.disabled = true;
            btn.textContent = 'Đang lưu…';
        });
        setStatusBanner('Đang lưu phiếu giao hàng...');

        try {
            const payload = collectInvoicePayload();
            const { ok, result } = await invoiceRequest({
                action: 'invoices_save',
                invoice: payload
            });
            if (!ok || !result?.success) throw new Error(result?.message || 'Không thể lưu phiếu.');
            const saved = await resolveSavedInvoice(result, payload);
            const idx = pageState.invoices.findIndex(x => String(x.id) === String(saved.id));
            if (idx >= 0) pageState.invoices[idx] = saved;
            else pageState.invoices.unshift(saved);

            loadInvoiceIntoForm(saved);
            renderSavedInvoices();
            setStatusBanner(`Đã lưu phiếu ${saved.invoiceNumber || ''}${result.local ? ' trên trình duyệt này' : ''}.`, 'is-success');
        } catch (err) {
            setStatusBanner(err.message || 'Không thể lưu phiếu.', 'is-error');
        } finally {
            pageState.saving = false;
            saveBtns.forEach(btn => {
                btn.disabled = false;
                btn.textContent = 'Lưu Phiếu';
            });
        }
    }

    async function deleteInvoiceById(id) {
        if (!id || !global.confirm('Bạn có chắc muốn xóa phiếu giao hàng này không?')) return;
        try {
            const { ok, result } = await invoiceRequest({ action: 'invoices_delete', id });
            if (!ok || !result?.success) throw new Error(result?.message || 'Không thể xóa.');
            pageState.invoices = pageState.invoices.filter(x => String(x.id) !== String(id));
            showInvoiceList();
        } catch (err) {
            setStatusBanner(`❌ ${err.message || 'Lỗi khi xóa.'}`, 'is-error');
        }
    }

    async function prepareInvoiceLogo(logo) {
        logo.crossOrigin = 'anonymous';
        await logo.decode().catch(async () => {
            logo.src = 'photowedding/logo/picflowpro-monogram.svg';
            await logo.decode().catch(() => {});
        });
        if (!logo.naturalWidth || !logo.naturalHeight) return;

        // Rasterize the SVG or photo in its square slot before html2canvas renders the sheet.
        const mark = document.createElement('canvas');
        mark.width = mark.height = 114;
        const fit = logo.style.objectFit === 'cover' ? Math.min : Math.max;
        const scale = mark.width / fit(logo.naturalWidth, logo.naturalHeight);
        const width = logo.naturalWidth * scale;
        const height = logo.naturalHeight * scale;
        mark.getContext('2d').drawImage(logo,
            (mark.width - width) / 2, (mark.height - height) / 2, width, height);
        logo.removeAttribute('crossorigin');
        logo.src = mark.toDataURL();
        await logo.decode();
    }

    async function captureInvoiceSheet(sheet) {
        const { width, height } = sheet.getBoundingClientRect();
        // Keep long PNGs within a conservative canvas size in mobile browsers.
        const scale = Math.min(2, 16384 / height, Math.sqrt(16777216 / (width * height)));
        return global.html2canvas(sheet, {
            backgroundColor: '#ffffff',
            scale,
            useCORS: true,
            scrollX: 0,
            scrollY: 0,
            windowWidth: 1024,
            windowHeight: 1123,
            onclone(documentClone) {
                documentClone.querySelector('.invoice-export-host').style.left = '0';
            }
        });
    }

    async function createInvoicePdf(sheet) {
        const pdf = new global.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const margin = 10;
        const usableWidth = pdf.internal.pageSize.getWidth() - margin * 2;
        const usableHeight = pdf.internal.pageSize.getHeight() - margin * 2;
        const pageHeight = Math.floor(sheet.getBoundingClientRect().width * usableHeight / usableWidth);
        const body = sheet.querySelector('tbody');
        const rows = Array.from(body.rows);
        const footer = sheet.querySelector('tfoot');
        const table = footer.parentElement;
        let pages = 0;

        const addPage = async () => {
            const canvas = await captureInvoiceSheet(sheet);
            const ratio = Math.min(usableWidth / canvas.width, usableHeight / canvas.height);
            const width = canvas.width * ratio;
            if (pages > 0) pdf.addPage();
            pdf.addImage(canvas, 'PNG', margin + (usableWidth - width) / 2, margin,
                width, canvas.height * ratio, undefined, 'FAST');
            pages += 1;
        };

        body.replaceChildren();
        footer.remove();
        for (const row of rows) {
            body.appendChild(row);
            if (body.rows.length > 1 && sheet.offsetHeight > pageHeight) {
                row.remove();
                await addPage();
                body.replaceChildren(row);
            }
        }
        table.appendChild(footer);
        if (body.rows.length > 1 && sheet.offsetHeight > pageHeight) {
            const lastRow = body.lastElementChild;
            lastRow.remove();
            footer.remove();
            await addPage();
            body.replaceChildren(lastRow);
            table.appendChild(footer);
        }
        await addPage();
        return pdf;
    }

    async function exportInvoiceFile(format) {
        if (pageState.exporting) return;
        if (!global.html2canvas || (format === 'pdf' && !global.jspdf?.jsPDF)) {
            global.alert('Thư viện xuất file chưa sẵn sàng. Vui lòng thử nút In phiếu.');
            return;
        }
        if (!validateAllFields()) {
            setStatusBanner('Vui lòng kiểm tra thông tin khách hàng và sản phẩm trước khi xuất phiếu.', 'is-error');
            return;
        }

        const code = (byId('invNumber').value.trim() || 'hoa-don-in-anh').replace(/[^a-zA-Z0-9-_]+/g, '-');
        const buttons = [byId('exportInvoicePdfBtn'), byId('exportInvoicePngBtn')];
        pageState.exporting = true;
        buttons.forEach(button => { button.disabled = true; });
        updateTotalsAndPreview();
        const host = document.createElement('div');
        host.className = 'invoice-export-host';
        host.setAttribute('aria-hidden', 'true');
        const sheet = byId('invoicePreviewSheet').cloneNode(true);
        sheet.removeAttribute('id');
        host.appendChild(sheet);
        document.body.appendChild(host);

        try {
            await prepareInvoiceLogo(sheet.querySelector('.sheet-brand img'));
            await document.fonts.ready;
            if (format === 'pdf') {
                const pdf = await createInvoicePdf(sheet);
                pdf.save(`${code}.pdf`);
                return;
            }
            const canvas = await captureInvoiceSheet(sheet);
            const link = document.createElement('a');
            link.href = canvas.toDataURL('image/png');
            link.download = `${code}.png`;
            document.body.appendChild(link);
            link.click();
            link.remove();
        } catch (err) {
            console.warn('Xuất phiếu thất bại:', err);
            global.alert('Không thể xuất file. Vui lòng thử nút In phiếu.');
        } finally {
            host.remove();
            buttons.forEach(button => { button.disabled = false; });
            pageState.exporting = false;
        }
    }

    function bindCustomerPicker() {
        const custSel = byId('invCustomerPicker');
        if (!custSel) return;
        pageState.customers.forEach(c => {
            const opt = document.createElement('option');
            opt.value = String(c.id);
            opt.textContent = `${c.name}${c.phone ? ` (${c.phone})` : ''}`;
            custSel.appendChild(opt);
        });
        custSel.addEventListener('change', () => {
            const c = pageState.customers.find(x => String(x.id) === custSel.value);
            if (!c) return;
            byId('invClientName').value = c.name || '';
            byId('invClientPhone').value = c.phone || '';
            validateClientNameField();
            updateTotalsAndPreview();
        });
    }

    async function boot() {
        try {
            const { result: session } = await API.callJson({ action: 'session_state' });
            if (!session?.user?.id) {
                const loginPath = global.location.protocol === 'file:' ? 'login.html' : 'login';
                global.location.replace(`${loginPath}?to=studio-invoices`);
                return;
            }
            state.dashboardUser = session.user;
            Dialog?.updateDashboardUser?.(session.user);

            const [initialInvoices, custRes] = await Promise.all([
                API.callJson({ action: 'invoices_list' }).catch(() => ({ result: { invoices: [] } })),
                API.callJson({ action: 'customers_list' }).catch(() => ({ result: { customers: [] } }))
            ]);
            usesPreviewStorage = usePreviewInvoiceStorage(session.user, initialInvoices);
            if (!usesPreviewStorage) {
                try {
                    const localCat = JSON.parse(localStorage.getItem(LOCAL_CATALOG_KEY) || 'null');
                    if (!API.isCloudAlbumMode() && Array.isArray(localCat) && localCat.length) pageState.catalog = localCat;
                } catch {}
            }
            const invRes = usesPreviewStorage
                ? await invoiceRequest({ action: 'invoices_list' })
                : initialInvoices;
            const catRes = await invoiceRequest({ action: 'invoice_catalog_load' }).catch(() => null);

            if (Array.isArray(catRes?.result?.catalog)) {
                pageState.catalog = catRes.result.catalog;
            }
            pageState.invoices = Array.isArray(invRes?.result?.invoices) ? invRes.result.invoices : [];
            pageState.customers = Array.isArray(custRes?.result?.customers) ? custRes.result.customers : [];

            renderCatalogList();
            bindCustomerPicker();

            renderSavedInvoices();

            const catalogCard = byId('catalogSetupCard');
            const catalogButton = byId('toggleCatalogSetupBtn');
            catalogButton.addEventListener('click', () => {
                catalogCard.hidden = !catalogCard.hidden;
                catalogButton.setAttribute('aria-expanded', String(!catalogCard.hidden));
            });
            byId('closeCatalogSetupBtn').addEventListener('click', () => {
                catalogCard.hidden = true;
                catalogButton.setAttribute('aria-expanded', 'false');
                catalogButton.focus();
            });
            byId('addCatalogProductBtn')?.addEventListener('click', addCatalogProduct);

            byId('addProductRowBtn')?.addEventListener('click', () => {
                pageState.items.push(normalizeRowItem({ mode: 'preset', name: '', qty: 1, price: 0, note: '' }));
                renderItemsTable();
                const selects = document.querySelectorAll('#invItemsBody .inv-product-select');
                selects[selects.length - 1]?.focus();
            });
            byId('addBlankRowBtn')?.addEventListener('click', () => {
                pageState.items.push(normalizeRowItem({ mode: 'manual', name: '', qty: 1, price: 0, note: '' }));
                renderItemsTable();
                const inputs = document.querySelectorAll('#invItemsBody .inv-product-input');
                inputs[inputs.length - 1]?.focus();
            });

            byId('invClientName')?.addEventListener('input', validateClientNameField);
            byId('invoiceEditorCard').addEventListener('input', () => {
                if (byId('invoiceStatusMsg').classList.contains('is-error')) setStatusBanner('');
            });
            byId('invoiceEditorCard').addEventListener('input', updateTotalsAndPreview);
            byId('invoiceEditorCard').addEventListener('change', updateTotalsAndPreview);
            byId('invoiceEditorCard').addEventListener('submit', saveInvoice);
            byId('saveInvoiceTopBtn')?.addEventListener('click', saveInvoice);
            byId('newInvoiceBtn').addEventListener('click', () => showInvoiceView());
            byId('backToInvoiceListBtn').addEventListener('click', () => {
                if (pageState.saving) return;
                const edited = JSON.stringify(collectInvoicePayload()) !== pageState.editorSnapshot;
                if (edited && !global.confirm('Rời phiếu và bỏ các thay đổi chưa lưu?')) return;
                showInvoiceList();
            });
            const userPanel = byId('userPanel');
            if (userPanel && userPanel.dataset.panelBound !== '1') {
                userPanel.dataset.panelBound = '1';
                userPanel.addEventListener('click', event => {
                    if (event.target.closest('[data-dashboard-dialog], .account-action')) return;
                    const isOpen = userPanel.classList.toggle('open');
                    userPanel.setAttribute('aria-expanded', String(isOpen));
                });
                document.addEventListener('click', event => {
                    if (!userPanel.contains(event.target)) {
                        userPanel.classList.remove('open');
                        userPanel.setAttribute('aria-expanded', 'false');
                    }
                });
            }
            byId('deleteCurrentInvoiceBtn').addEventListener('click', () => deleteInvoiceById(pageState.activeId));
            byId('printInvoiceBtn').addEventListener('click', () => {
                if (!validateAllFields()) {
                    setStatusBanner('Vui lòng kiểm tra thông tin khách hàng và sản phẩm trước khi in phiếu.', 'is-error');
                    return;
                }
                updateTotalsAndPreview();
                global.print();
            });
            byId('exportInvoicePdfBtn').addEventListener('click', () => exportInvoiceFile('pdf'));
            byId('exportInvoicePngBtn').addEventListener('click', () => exportInvoiceFile('png'));
        } catch (err) {
            console.error('Lỗi khởi tạo trang Hóa đơn in ảnh:', err);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);
