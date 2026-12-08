(function (root) {
    'use strict';

    const brands = ['LG', 'Daikin', 'Toshiba', 'Bosch', 'Hisense', 'Samsung'];
    const localIds = new Map(brands.map(brand => [brand, 'kundenkatalog-2026-27-' + brand.toLowerCase()]));
    const prefix = 'data:application/pdf;base64,';

    function brandFromFilename(name) {
        const words = String(name).toLowerCase().split(/[^a-z0-9]+/);
        const matches = brands.filter(brand => words.includes(brand.toLowerCase()));
        return matches.length === 1 ? matches[0] : null;
    }

    async function readPdf(file) {
        if (file.size < 5 || file.size > 20 * 1024 * 1024 || await file.slice(0, 5).text() !== '%PDF-') {
            throw new Error('Das PDF ist ungültig oder größer als 20 MB.');
        }
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Das PDF konnte nicht gelesen werden.'));
            reader.readAsDataURL(new Blob([file], {type: 'application/pdf'}));
        });
    }

    function openPdf(record) {
        const bytes = Uint8Array.from(atob(record.pdf.slice(prefix.length)), letter => letter.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], {type: 'application/pdf'}));
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 120000);
    }

    function render(selectedBrand) {
        const brand = brands.includes(selectedBrand) ? selectedBrand : null;
        const shell = document.createElement('section');
        shell.className = 'ktm-customer-catalogs';
        const catalogIcon = '<svg aria-hidden="true" width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5.5C9.5 3.8 6.3 3.6 3 4.5v13c3.3-.9 6.5-.7 9 1s5.7-1.9 9-1v-13c-3.3-.9-6.5-.7-9 1v13"/><path d="M6 8h3m-3 3h3m6-3h3m-3 3h3"/></svg>';

        if (brand) {
            shell.innerHTML = '<div class="ktm-customer-catalog-bar">' +
                '<button type="button" class="btn btn-outline" data-ktm-catalog-back>← Alle Marken</button>' +
                '<button type="button" class="btn btn-outline" data-ktm-catalog-pdf hidden>Original-PDF ansehen</button></div>' +
                '<div data-ktm-brand-view></div>';
            contentArea.replaceChildren(shell);
            shell.querySelector('[data-ktm-catalog-back]').addEventListener('click', () => app.navigate('kundenkataloge'));
            db.get('catalogPages', localIds.get(brand)).then(record => {
                if (!shell.isConnected || record?.kind !== 'pdf' || !record.pdf?.startsWith(prefix)) return;
                const button = shell.querySelector('[data-ktm-catalog-pdf]');
                button.hidden = false;
                button.addEventListener('click', () => openPdf(record));
            }).catch(() => showToast('Das lokal gespeicherte PDF konnte nicht gelesen werden.', 'error'));
            root.openKtmProjectCatalog(null, null, null, {brand, host: shell.querySelector('[data-ktm-brand-view]')});
            return;
        }

        shell.innerHTML = '<header class="ktm-customer-catalog-intro"><h2>Klimageräte nach Marke</h2>' +
            '<p>Wähle eine Marke, um Geräte, Serien und Verkaufspreise anzusehen.</p></header>' +
            '<div class="ktm-customer-brand-grid">' +
            brands.map(brand => '<button type="button" class="ktm-customer-brand" data-ktm-catalog-brand="' + brand + '">' +
                '<span class="ktm-customer-brand-icon">' + catalogIcon + '</span><strong>' + brand + '</strong>' +
                '<span aria-hidden="true" class="ktm-customer-brand-arrow">›</span></button>').join('') +
            '</div><details class="ktm-customer-catalog-import"><summary>Original-PDFs auf diesem Gerät</summary>' +
            '<p>Wähle die Katalogdateien aus. KTM erkennt die Marke im Dateinamen und speichert jedes PDF auf diesem Gerät.</p>' +
            '<input type="file" accept=".pdf,application/pdf" multiple aria-label="Katalog-PDFs auswählen">' +
            '<p role="status" data-ktm-catalog-import-status></p></details>';
        contentArea.replaceChildren(shell);
        shell.querySelectorAll('[data-ktm-catalog-brand]').forEach(button => {
            button.addEventListener('click', () => app.navigate('kundenkataloge', button.dataset.ktmCatalogBrand));
        });
        const input = shell.querySelector('input[type=file]');
        const status = shell.querySelector('[data-ktm-catalog-import-status]');
        input.addEventListener('change', async () => {
            const files = Array.from(input.files);
            if (!files.length) return;
            input.disabled = true;
            status.textContent = 'Katalog-PDFs werden gespeichert …';
            const saved = new Set();
            const errors = [];
            for (const file of files) {
                const brand = brandFromFilename(file.name);
                if (!brand || saved.has(brand)) {
                    errors.push(file.name + (brand ? ' · Marke bereits in dieser Auswahl' : ' · Marke im Dateinamen fehlt'));
                    continue;
                }
                try {
                    const pdf = await readPdf(file);
                    await db.putLocalOnly('catalogPages', {
                        id: localIds.get(brand), brand, kind: 'pdf', name: file.name, pdf, createdAt: Date.now()
                    });
                    saved.add(brand);
                } catch (error) {
                    errors.push(file.name + ' · ' + (error.message || 'Speichern fehlgeschlagen'));
                }
            }
            status.textContent = [
                saved.size ? 'Gespeichert: ' + [...saved].join(', ') + '.' : '',
                errors.join(' | ')
            ].filter(Boolean).join(' ');
            input.disabled = false;
            input.value = '';
        });
    }

    root.ktmCustomerCatalogs = {render};
})(globalThis);
