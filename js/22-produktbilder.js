/* Katalogfotos sind nur Anzeige. Keine Material-, Preis- oder Projektdaten werden geändert. */
function materialPhotoInfo(material) {
    if (!material) return [];
    function safeExisting(value) {
        if (typeof value !== 'string' || /[\s"'<>]/.test(value)) return false;
        return /^https:\/\//i.test(value) || /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(value)
            || /^(?!\/\/)(?:\.?\/)?[a-z0-9_/.-]+\.(?:png|jpe?g|webp|gif|avif)$/i.test(value);
    }
    const uploaded = [...(Array.isArray(material.images) ? material.images : []), material.image]
        .filter(safeExisting);
    if (uploaded.length) return [...new Set(uploaded)].map(src => [src, '', 'Eigenes Produktbild']);
    if (typeof KTM_PRODUCT_PHOTOS === 'undefined') return [];
    const brand = String(material.manufacturer || '').trim().toUpperCase();
    if (!brand || brand.includes('|')) return [];
    let code = String(material.articleNumber || '').replace(/\s*\(Multi\)\s*$/i, '').trim();
    if (!code && String(material.name || '').toUpperCase().startsWith(brand + ' ')) {
        code = String(material.name).slice(brand.length + 1).trim();
    }
    const key = brand + '|' + code.toUpperCase().replace(/\s+/g, '');
    return Object.hasOwn(KTM_PRODUCT_PHOTOS, key) ? KTM_PRODUCT_PHOTOS[key] : [];
}

function materialPhotoMarkup(material, opts = {}) {
    const pic = opts.photo || materialPhotoInfo(material)[0];
    const fallback = opts.fallback || '';
    if (!pic) return fallback ? '<span>' + fallback + '</span>' : '';
    const [src, , label] = pic;
    const desc = (material.name || 'Produkt') + ' · ' + label;
    const attrs = opts.zoom ? ' onclick="app.viewImage(' + escapeHtml(JSON.stringify(src)) + ')"' : '';
    return '<img class="ktm-material-photo" src="' + escapeHtml(src) + '" alt="' + escapeHtml(desc)
        + '" title="' + escapeHtml(label) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer"'
        + ' onerror="this.hidden=true"' + attrs + '>' + (fallback ? '<span class="ktm-material-img-fallback">' + fallback + '</span>' : '');
}

function materialPhotoCredit(material) {
    const photos = materialPhotoInfo(material);
    const links = [...new Map(photos.filter(p => p[1]).map(p => [p[1], p[2]])).entries()];
    return !links.length ? '' : '<div class="ktm-photo-credits">Foto: ' + links.map(([url, label]) =>
        '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(label) + ' · Quelle</a>'
    ).join(' / ') + (photos.length > 1 ? ' · Komponenten einzeln abgebildet' : '') + '</div>';
}
