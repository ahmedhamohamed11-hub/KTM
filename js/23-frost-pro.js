/* Bedienung des kleinen Suchfeldes, ohne Daten- oder Sync-Zugriff. */
document.addEventListener('DOMContentLoaded', () => {
    const button = document.getElementById('frostSearchToggle');
    const input = document.getElementById('globalSearch');
    const bar = document.getElementById('topbar');
    if (!button || !input || !bar) return;
    function open(on, focus = false) {
        bar.classList.toggle('frost-search-open', on);
        button.setAttribute('aria-expanded', String(on));
        button.setAttribute('aria-label', on ? 'Suche einklappen' : 'Suche öffnen');
        if (focus) (on ? input : button).focus();
    }
    button.addEventListener('click', () => open(button.getAttribute('aria-expanded') !== 'true', true));
    input.addEventListener('keydown', e => {
        if (e.key === 'Escape' && button.getAttribute('aria-expanded') === 'true') open(false, true);
    });
    document.addEventListener('click', e => {
        if (!bar.contains(e.target) && button.getAttribute('aria-expanded') === 'true') open(false);
    });
});
