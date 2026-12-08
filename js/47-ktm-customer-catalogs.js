(function (root) {
    'use strict';

    const brands = ['LG', 'Daikin', 'Toshiba', 'Bosch', 'Hisense', 'Samsung'];
    const prefix = 'data:application/pdf;base64,';
    const pdfLibrary = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/';
    const icon = '<svg aria-hidden="true" width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5.5C9.5 3.8 6.3 3.6 3 4.5v13c3.3-.9 6.5-.7 9 1s5.7-1.9 9-1v-13c-3.3-.9-6.5-.7-9 1v13"/><path d="M6 8h3m-3 3h3m6-3h3m-3 3h3"/></svg>';
    const positions = new Map();
    const lastPages = new Map();
    const localId = brand => 'kundenkatalog-2026-27-' + brand.toLowerCase();
    const route = (brand, page) => brand + ':' + page;
    let activeBook;
    let shelfPosition = 0;

    function brandFromFilename(name) {
        const words = String(name).toLowerCase().split(/[^a-z0-9]+/);
        const matches = brands.filter(brand => words.includes(brand.toLowerCase()));
        return matches.length === 1 ? matches[0] : null;
    }

    async function savePdf(file, brand) {
        if (file.size < 5 || file.size > 20 * 1024 * 1024 || await file.slice(0, 5).text() !== '%PDF-') {
            throw new Error('Das PDF ist ungültig oder größer als 20 MB.');
        }
        const pdf = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Das PDF konnte nicht gelesen werden.'));
            reader.readAsDataURL(new Blob([file], {type: 'application/pdf'}));
        });
        await db.putLocalOnly('catalogPages', {
            id: localId(brand), brand, kind: 'pdf', name: file.name, pdf, createdAt: Date.now()
        });
    }

    function bindImport(host, selectedBrand, onSaved) {
        const input = host.querySelector('input[type=file]');
        const status = host.querySelector('[data-ktm-catalog-import-status]');
        input.addEventListener('change', async () => {
            const files = Array.from(input.files);
            if (!files.length) return;
            input.disabled = true;
            status.textContent = 'Katalog-PDFs werden gespeichert …';
            const saved = new Set();
            const errors = [];
            for (const file of files) {
                const namedBrand = brandFromFilename(file.name);
                const brand = selectedBrand || namedBrand;
                if (!brand || selectedBrand && namedBrand && namedBrand !== selectedBrand) {
                    errors.push(file.name + ' · Die Marke im Dateinamen passt nicht zur Auswahl.');
                    continue;
                }
                if (saved.has(brand)) {
                    errors.push(file.name + ' · Marke bereits in dieser Auswahl.');
                    continue;
                }
                try {
                    await savePdf(file, brand);
                    saved.add(brand);
                } catch (error) {
                    errors.push(file.name + ' · ' + (error.message || 'Speichern fehlgeschlagen'));
                }
            }
            status.textContent = [
                saved.size ? 'Gespeichert: ' + [...saved].join(', ') + '.' : '',
                errors.join(' ')
            ].filter(Boolean).join(' ');
            input.disabled = false;
            input.value = '';
            if (saved.size && host.isConnected) onSaved?.();
        });
    }

    function pdfBytes(record) {
        return Uint8Array.from(atob(record.pdf.slice(prefix.length)), letter => letter.charCodeAt(0));
    }

    function openOriginal(record) {
        const url = URL.createObjectURL(new Blob([pdfBytes(record)], {type: 'application/pdf'}));
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 120000);
    }

    function mountBook(shell, bookHost, brand, record, initialPage, onDispose) {
        bookHost.innerHTML = '<div class="ktm-pdf-book" tabindex="-1">' +
            '<div class="ktm-pdf-toolbar" hidden>' +
            '<button type="button" class="btn btn-outline" data-ktm-pdf-prev aria-label="Vorherige Seite">←</button>' +
            '<label><span>Seite</span><select aria-label="Seite auswählen" data-ktm-pdf-page></select></label>' +
            '<button type="button" class="btn btn-outline" data-ktm-pdf-next aria-label="Nächste Seite">→</button>' +
            '<button type="button" class="btn btn-outline" data-ktm-pdf-zoom aria-pressed="false">Vergrößern</button></div>' +
            '<p class="ktm-pdf-status" role="status">Originalkatalog wird geladen …</p>' +
            '<div class="ktm-pdf-stage" aria-label="Katalogseite"></div>' +
            '<button type="button" class="btn btn-outline ktm-pdf-original" hidden>Original-PDF im Browser öffnen</button></div>';
        const book = bookHost.firstElementChild;
        const toolbar = book.querySelector('.ktm-pdf-toolbar');
        const previous = book.querySelector('[data-ktm-pdf-prev]');
        const next = book.querySelector('[data-ktm-pdf-next]');
        const choose = book.querySelector('[data-ktm-pdf-page]');
        const zoom = book.querySelector('[data-ktm-pdf-zoom]');
        const status = book.querySelector('.ktm-pdf-status');
        const stage = book.querySelector('.ktm-pdf-stage');
        const original = book.querySelector('.ktm-pdf-original');
        let current = initialPage;
        let displayed;
        let documentTask;
        let pdf;
        let drawing;
        let sequence = 0;

        const observer = new MutationObserver(() => {
            if (shell.isConnected && book.isConnected) return;
            observer.disconnect();
            contentArea.removeEventListener('scroll', remember);
            drawing?.cancel();
            documentTask?.destroy().catch(() => {});
            onDispose();
        });
        observer.observe(contentArea, {childList: true, subtree: true});

        function remember() {
            if (displayed !== current) return;
            positions.set(route(brand, displayed), {
                top: contentArea.scrollTop, left: stage.scrollLeft, zoomed: stage.classList.contains('zoomed')
            });
        }

        contentArea.addEventListener('scroll', remember, {passive: true});
        stage.addEventListener('scroll', remember, {passive: true});

        function zoomTo(zoomed) {
            stage.classList.toggle('zoomed', zoomed);
            zoom.setAttribute('aria-pressed', String(zoomed));
            zoom.textContent = zoomed ? 'Ganze Breite' : 'Vergrößern';
        }

        function fallback(message) {
            status.hidden = false;
            status.textContent = message;
            original.hidden = false;
        }

        async function show(requestedPage) {
            if (!pdf) {
                current = requestedPage;
                return;
            }
            const pageNumber = Math.max(1, Math.min(requestedPage, pdf.numPages));
            if (displayed === pageNumber && current === pageNumber) return;
            remember();
            current = pageNumber;
            lastPages.set(brand, pageNumber);
            choose.value = String(pageNumber);
            previous.disabled = pageNumber === 1;
            next.disabled = pageNumber === pdf.numPages;
            const version = ++sequence;
            drawing?.cancel();
            status.hidden = false;
            status.textContent = 'Seite ' + pageNumber + ' wird geladen …';

            try {
                const page = await pdf.getPage(pageNumber);
                if (sequence !== version || !book.isConnected) return;
                const width = page.getViewport({scale: 1}).width;
                const viewport = page.getViewport({scale: Math.min(3, 2000 / width)});
                const canvas = document.createElement('canvas');
                canvas.width = Math.ceil(viewport.width);
                canvas.height = Math.ceil(viewport.height);
                canvas.setAttribute('role', 'img');
                canvas.setAttribute('aria-label', brand + ' Originalkatalog, Seite ' + pageNumber + ' von ' + pdf.numPages);
                drawing = page.render({canvasContext: canvas.getContext('2d'), viewport});
                await drawing.promise;
                page.cleanup();
                if (sequence !== version || !book.isConnected) return;
                stage.replaceChildren(canvas);
                status.hidden = true;
                displayed = pageNumber;
                const position = positions.get(route(brand, pageNumber));
                zoomTo(position?.zoomed || false);
                contentArea.scrollTop = position?.top || 0;
                stage.scrollLeft = position?.left || 0;
            } catch (error) {
                if (sequence !== version || !book.isConnected || error.name === 'RenderingCancelledException') return;
                stage.replaceChildren();
                fallback('Diese Seite konnte nicht angezeigt werden. Das Original-PDF lässt sich im Browser öffnen.');
            }
        }

        function turn(page) {
            if (pdf && page >= 1 && page <= pdf.numPages && page !== current) {
                app.navigate('kundenkataloge', route(brand, page));
            }
        }

        previous.addEventListener('click', () => turn(current - 1));
        next.addEventListener('click', () => turn(current + 1));
        choose.addEventListener('change', () => turn(Number(choose.value)));
        zoom.addEventListener('click', () => zoomTo(!stage.classList.contains('zoomed')));
        original.addEventListener('click', () => openOriginal(record));
        book.addEventListener('keydown', event => {
            if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.target === choose || stage.classList.contains('zoomed')) return;
            event.preventDefault();
            turn(current + (event.key === 'ArrowRight' ? 1 : -1));
        });

        async function load() {
            try {
                const renderer = await import(pdfLibrary + 'pdf.min.mjs');
                if (!book.isConnected) return;
                renderer.GlobalWorkerOptions.workerSrc = pdfLibrary + 'pdf.worker.min.mjs';
                documentTask = renderer.getDocument({data: pdfBytes(record), isEvalSupported: false});
                pdf = await documentTask.promise;
                if (!book.isConnected) return;
                for (let page = 1; page <= pdf.numPages; page++) {
                    choose.add(new Option(page + ' / ' + pdf.numPages, String(page)));
                }
                toolbar.hidden = false;
                void show(current);
            } catch {
                if (book.isConnected) fallback('Die Seitenansicht konnte nicht geladen werden. Öffne das Original-PDF im Browser.');
            }
        }

        void load();
        return {brand, shell, show, remember};
    }

    function render(param) {
        const [requestedBrand, requestedPage] = String(param ?? '').split(':');
        const brand = brands.includes(requestedBrand) ? requestedBrand : null;
        const page = /^[1-9]\d*$/.test(requestedPage ?? '') ? Number(requestedPage) : 1;
        if (brand && activeBook?.brand === brand && activeBook.shell.isConnected) {
            void activeBook.show(page);
            return;
        }
        activeBook?.remember();
        const shell = document.createElement('section');
        shell.className = 'ktm-customer-catalogs';
        contentArea.replaceChildren(shell);

        if (brand) {
            shell.innerHTML = '<div class="ktm-customer-catalog-bar">' +
                '<button type="button" class="btn btn-outline" data-ktm-catalog-back>← Alle Marken</button>' +
                '<h2>' + brand + ' · Originalkatalog</h2></div>' +
                '<div data-ktm-brand-view><p role="status">Katalog wird gesucht …</p></div>';
            shell.querySelector('[data-ktm-catalog-back]').addEventListener('click', () => app.navigate('kundenkataloge'));
            const host = shell.querySelector('[data-ktm-brand-view]');
            contentArea.scrollTop = 0;
            db.get('catalogPages', localId(brand)).then(record => {
                if (!shell.isConnected) return;
                if (record?.kind === 'pdf' && record.pdf?.startsWith(prefix)) {
                    const instance = mountBook(shell, host, brand, record, page, () => {
                        if (activeBook === instance) activeBook = undefined;
                    });
                    activeBook = instance;
                    return;
                }
                host.innerHTML = '<div class="panel ktm-pdf-import-one"><p>Wähle den ' + brand + '-Katalog als PDF. KTM speichert ihn auf diesem Gerät.</p>' +
                    '<input type="file" accept=".pdf,application/pdf" aria-label="Original-PDF auswählen">' +
                    '<p role="status" data-ktm-catalog-import-status></p></div>';
                bindImport(host, brand, () => render(route(brand, page)));
            }).catch(() => {
                if (shell.isConnected) host.textContent = 'Der gespeicherte Katalog konnte nicht gelesen werden.';
            });
            return;
        }

        shell.innerHTML = '<header class="ktm-customer-catalog-intro"><h2>Original-Kataloge</h2></header>' +
            '<div class="ktm-customer-brand-grid">' +
            brands.map(brand => '<button type="button" class="ktm-customer-brand" data-ktm-catalog-brand="' + brand + '">' +
                '<span class="ktm-customer-brand-icon">' + icon + '</span><strong>' + brand + '</strong>' +
                '<span aria-hidden="true" class="ktm-customer-brand-arrow">›</span></button>').join('') +
            '</div><details class="ktm-customer-catalog-import"><summary>Original-PDFs auf diesem Gerät</summary>' +
            '<p>Du kannst mehrere Kataloge gemeinsam auswählen. KTM erkennt die Marke im Dateinamen.</p>' +
            '<input type="file" accept=".pdf,application/pdf" multiple aria-label="Katalog-PDFs auswählen">' +
            '<p role="status" data-ktm-catalog-import-status></p></details>';
        contentArea.scrollTop = shelfPosition;
        shell.querySelectorAll('[data-ktm-catalog-brand]').forEach(button => {
            button.addEventListener('click', () => {
                shelfPosition = contentArea.scrollTop;
                const name = button.dataset.ktmCatalogBrand;
                app.navigate('kundenkataloge', route(name, lastPages.get(name) || 1));
            });
        });
        bindImport(shell);
    }

    root.ktmCustomerCatalogs = {render};
})(globalThis);
