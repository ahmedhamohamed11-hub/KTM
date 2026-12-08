        // ============================================================
        // ====== Katalogseite direkt aus dem Angebot öffnen ==========
        // ============================================================
        // katalog-seiten/index.json: normierter Modellcode -> Seiten-ID im Katalog.
        // Erkennt Modellnummern in Bezeichnung/Artikelnummer einer Position.
        (function () {
            let idx = null, loading = null;
            const norm = t => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
            function load() {
                if (idx) return Promise.resolve(idx);
                if (!loading) loading = fetch('katalog-seiten/index.json?v=2627d').then(r => r.ok ? r.json() : {}).catch(() => ({})).then(d => (idx = d || {}));
                return loading;
            }
            function findPage(text) {
                if (!idx) return null;
                const toks = (String(text || '').match(/[A-Za-z0-9][A-Za-z0-9.\/\-]{4,}/g) || []).map(norm)
                    .filter(t => t.length >= 6 && /[A-Z]/.test(t) && /\d/.test(t));
                const keys = Object.keys(idx);
                for (const t of toks) {
                    if (idx[t]) return idx[t];
                    const k = keys.find(k => k.startsWith(t)) || keys.find(k => t.startsWith(k));
                    if (k) return idx[k];
                }
                return null;
            }
            async function decorate(box, positions) {
                await load();
                box.querySelectorAll('.ae-kat').forEach(btn => {
                    const p = positions[Number(btn.dataset.i)];
                    const seite = p && findPage(`${p.name || ''} ${p.articleNumber || ''} ${p.description || ''}`);
                    if (!seite) return;
                    btn.hidden = false;
                    btn.onclick = () => openOverlay(seite);
                });
            }
            // Katalog ÜBER dem Angebot öffnen – das Angebot bleibt offen, nichts geht verloren.
            function openOverlay(seite) {
                document.getElementById('ktmKatOverlay')?.remove();
                const ov = document.createElement('div');
                ov.id = 'ktmKatOverlay';
                ov.style.cssText = 'position:fixed;inset:0;z-index:10050;background:var(--bg-secondary,#fff);display:flex;flex-direction:column;';
                ov.innerHTML = '<div style="display:flex;justify-content:flex-end;padding:6px 10px;border-bottom:1px solid var(--border,#ddd);">' +
                    '<button type="button" class="btn btn-sm btn-primary">✕ Katalog schließen</button></div>' +
                    '<iframe src="katalog.html?v=2627d&seite=' + encodeURIComponent(seite) + '" style="flex:1;border:0;width:100%;" title="Katalogseite"></iframe>';
                ov.querySelector('button').addEventListener('click', () => ov.remove());
                document.body.appendChild(ov);
            }
            window.ktmKatalogLink = { load, findPage, decorate, openOverlay };
        })();
