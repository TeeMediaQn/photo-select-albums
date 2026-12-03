(function initReportsPage(global) {
    const { state } = global.PhotoSelectApp;
    const API = global.PhotoSelectAPI;
    const Dialog = global.PhotoSelectDialog;
    const Theme = global.PhotoSelectTheme;

    let latestReport = null;

    function formatMoney(value) {
        return `${new Intl.NumberFormat('vi-VN').format(Math.max(0, Number(value) || 0))} VNĐ`;
    }

    function escapeHtml(value) {
        return String(value || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    }

    function renderRevenueChart(contracts = []) {
        const container = document.getElementById('reportRevenueChart');
        const tooltip = document.getElementById('reportChartTooltip');
        const wrap = document.getElementById('reportRevenueChartWrap');
        if (!container) return;

        // Tổng hợp 6 tháng gần nhất từ danh sách hợp đồng thực tế
        const now = new Date();
        const buckets = [];
        for (let i = 5; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            buckets.push({
                key,
                label: `T${d.getMonth() + 1}/${String(d.getFullYear()).slice(2)}`,
                revenue: 0,
                deposit: 0
            });
        }
        const bucketMap = new Map(buckets.map(b => [b.key, b]));
        contracts.forEach(c => {
            const rawDate = String(c.contractDate || c.shootDate || '').slice(0, 7);
            const target = bucketMap.get(rawDate) || buckets[buckets.length - 1];
            target.revenue += Math.max(0, Number(c.totalPrice) || 0);
            target.deposit += Math.max(0, Number(c.deposit) || 0);
        });

        const maxVal = Math.max(10000000, ...buckets.map(b => Math.max(b.revenue, b.deposit)));
        const width = 680;
        const height = 210;
        const padLeft = 56;
        const padRight = 16;
        const padTop = 18;
        const padBottom = 32;
        const chartW = width - padLeft - padRight;
        const chartH = height - padTop - padBottom;
        const groupW = chartW / buckets.length;
        const barW = Math.min(26, groupW * 0.28);

        const gridLines = [0, 0.25, 0.5, 0.75, 1].map(ratio => {
            const y = padTop + chartH * (1 - ratio);
            const valLabel = `${Math.round((maxVal * ratio) / 1000000)}tr`;
            return `<line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="var(--border)" stroke-dasharray="${ratio === 0 ? '0' : '3 4'}" />
                    <text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" style="font-size:var(--text-xs)" fill="var(--muted)">${valLabel}</text>`;
        }).join('');

        const barsSvg = buckets.map((b, idx) => {
            const cx = padLeft + groupW * idx + groupW / 2;
            const revH = Math.max(2, (b.revenue / maxVal) * chartH);
            const depH = Math.max(2, (b.deposit / maxVal) * chartH);
            const revY = padTop + chartH - revH;
            const depY = padTop + chartH - depH;
            return `<g class="report-chart-group" data-idx="${idx}">
                <rect class="report-chart-bar" x="${cx - barW - 3}" y="${revY}" width="${barW}" height="${revH}" rx="4" fill="var(--text)" />
                <rect class="report-chart-bar" x="${cx + 3}" y="${depY}" width="${barW}" height="${depH}" rx="4" fill="var(--accent)" />
                <text x="${cx}" y="${height - 10}" text-anchor="middle" style="font-size:var(--text-xs)" font-weight="600" fill="var(--muted)">${b.label}</text>
            </g>`;
        }).join('');

        container.innerHTML = `<svg class="report-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Biểu đồ doanh thu và đặt cọc 6 tháng gần nhất">${gridLines}${barsSvg}</svg>`;

        if (tooltip && wrap) {
            container.querySelectorAll('.report-chart-group').forEach(group => {
                const idx = Number(group.dataset.idx);
                const b = buckets[idx];
                group.addEventListener('mouseenter', e => {
                    const rect = wrap.getBoundingClientRect();
                    tooltip.innerHTML = `<strong>Tháng ${b.label}</strong><br>Hợp đồng: ${formatMoney(b.revenue)}<br>Đặt cọc: ${formatMoney(b.deposit)}`;
                    tooltip.style.left = `${Math.min(Math.max(e.clientX - rect.left, 80), rect.width - 80)}px`;
                    tooltip.style.top = `${Math.max(e.clientY - rect.top - 58, 4)}px`;
                    tooltip.classList.add('is-visible');
                });
                group.addEventListener('mouseleave', () => tooltip.classList.remove('is-visible'));
            });
        }
    }

    function renderBars(rows) {
        const container = document.getElementById('reportBars');
        const maxVal = Math.max(1, ...rows.map(r => r.value));
        container.innerHTML = rows.map(row => `
            <div class="report-bar-row">
                <div class="report-bar-head"><span>${escapeHtml(row.label)}</span><span>${row.value}</span></div>
                <div class="report-bar-track"><div class="report-bar-fill" style="width:${Math.round((row.value / maxVal) * 100)}%"></div></div>
            </div>
        `).join('');
    }

    async function loadReports() {
        const statusMsg = document.getElementById('reportStatusMsg');
        try {
            const { result: session } = await API.callJson({ action: 'session_state' });
            if (!session?.user?.id) {
                const loginPath = global.location.protocol === 'file:' ? 'login.html' : 'login';
                global.location.replace(`${loginPath}?to=studio-reports`);
                return;
            }
            state.dashboardUser = session.user;
            Dialog.updateDashboardUser(session.user);
            const { ok, result } = await API.callJson({ action: 'reports_summary' });
            if (!ok || !result.success) throw new Error(result.message || 'Không thể tải báo cáo.');

            const rep = result.report || {};
            latestReport = rep;
            document.getElementById('repContractRevenue').textContent = formatMoney(rep.totalContractValue);
            document.getElementById('repContractDeposit').textContent = formatMoney(rep.totalContractDeposit);
            document.getElementById('repSelectedPhotos').textContent = String(rep.totalSelectedPhotos || 0);
            document.getElementById('repTotalComments').textContent = String(rep.totalComments || 0);

            renderBars([
                { label: 'Album đang hoạt động', value: rep.totalAlbums || 0 },
                { label: 'Album cho khách lưu ảnh', value: rep.allowedAlbums || 0 },
                { label: 'Khách hàng đang chăm sóc / đã chốt', value: rep.totalCustomers || 0 },
                { label: 'Thợ chụp đang hoạt động', value: rep.activePhotographers || 0 },
                { label: 'Hợp đồng đã lưu', value: rep.totalContracts || 0 }
            ]);

            const contracts = Array.isArray(rep.recentContracts) ? rep.recentContracts : [];
            renderRevenueChart(contracts);
            const tbody = document.getElementById('repContractsBody');
            tbody.innerHTML = contracts.length
                ? contracts.map(item => `<tr><td><strong>${escapeHtml(item.contractNumber || '—')}</strong></td><td>${escapeHtml(item.clientName || '—')}</td><td>${formatMoney(item.totalPrice)}</td><td>${formatMoney(item.deposit)}</td></tr>`).join('')
                : '<tr><td colspan="4" style="color:var(--muted);text-align:center;">Chưa có hợp đồng nào được lưu.</td></tr>';

            statusMsg.textContent = 'Số liệu đã cập nhật từ máy chủ.';
        } catch (error) {
            statusMsg.textContent = error.message || 'Không thể tải báo cáo.';
            statusMsg.classList.add('error');
        }
    }

    document.getElementById('exportReportCsvBtn').addEventListener('click', () => {
        if (!latestReport) return;
        const lines = [
            'Chi tieu,Gia tri',
            `Tong album,${latestReport.totalAlbums || 0}`,
            `Album cho khach luu,${latestReport.allowedAlbums || 0}`,
            `Anh khach da chon,${latestReport.totalSelectedPhotos || 0}`,
            `Tong binh luan,${latestReport.totalComments || 0}`,
            `Tong tho chup,${latestReport.totalPhotographers || 0}`,
            `Tho dang hoat dong,${latestReport.activePhotographers || 0}`,
            `Tong khach hang,${latestReport.totalCustomers || 0}`,
            `Tong hop dong,${latestReport.totalContracts || 0}`,
            `Doanh thu hop dong,${latestReport.totalContractValue || 0}`,
            `Da dat coc,${latestReport.totalContractDeposit || 0}`
        ];
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `photo-select-report-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
    });

    document.querySelectorAll('[data-dashboard-dialog]').forEach(button => {
        button.addEventListener('click', event => {
            event.stopPropagation();
            Dialog.openDashboardDialog(button.dataset.dashboardDialog);
        });
    });
    document.getElementById('dashboardDialogBody').addEventListener('click', event => {
        const sectionBtn = event.target.closest('[data-dashboard-setting-section]');
        if (sectionBtn) {
            Dialog.renderDashboardSettingsSection(sectionBtn.dataset.dashboardSettingSection);
            return;
        }
        const themeBtn = event.target.closest('[data-dashboard-theme-option]');
        if (themeBtn) Theme.setDashboardTheme(themeBtn.dataset.dashboardThemeOption);
    });
    document.getElementById('dashboardDialogBody').addEventListener('submit', Dialog.handlePasswordSubmit);
    document.getElementById('dashboardDialogClose').addEventListener('click', () => document.getElementById('dashboardDialog').classList.remove('is-open'));
    document.getElementById('dashboardDialog').addEventListener('click', event => {
        if (event.target.id === 'dashboardDialog') event.currentTarget.classList.remove('is-open');
    });
    document.getElementById('userPanel').addEventListener('click', event => {
        if (event.target.closest('.account-action')) return;
        const isOpen = event.currentTarget.classList.toggle('open');
        event.currentTarget.setAttribute('aria-expanded', String(isOpen));
    });

    loadReports();
})(window);
