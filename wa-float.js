/*
 * wa-float.js: shared behaviour for the floating WhatsApp button (.mr-wa-float)
 * on pages that use the shared design system (components.css).
 * Load with: <script src="/wa-float.js?v=2" defer></script>
 */
// At every screen width, the floating WhatsApp button steps aside (fades out) while it
// would cover another link or button, or the quick tour information card,
// so it never blocks a booking button, any other control or key facts.
// Its link, label and tracking are unchanged.
(function () {
    const fab = document.querySelector('.mr-wa-float');
    if (!fab || !document.elementsFromPoint) return;
    const avoid = 'a, button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), .mr-facts';
    let targets = null; // cached; refreshed when elements are added to the page
    const covers = () => {
        const f = fab.getBoundingClientRect(), pad = 8;
        const L = f.left - pad, R = f.right + pad, T = f.top - pad, B = f.bottom + pad;
        if (!targets) targets = document.querySelectorAll(avoid);
        for (const el of targets) {
            if (el === fab || fab.contains(el) || el.contains(fab)) continue;
            for (const r of el.getClientRects()) {
                if (!r.width || !r.height || r.right <= L || r.left >= R || r.bottom <= T || r.top >= B) continue;
                // Only count it if it is really rendered there (skips hidden items such as the closed menu).
                const x = Math.min(Math.max((Math.max(r.left, L) + Math.min(r.right, R)) / 2, 0), innerWidth - 1);
                const y = Math.min(Math.max((Math.max(r.top, T) + Math.min(r.bottom, B)) / 2, 0), innerHeight - 1);
                if (document.elementsFromPoint(x, y).some((hit) => el.contains(hit))) return true;
            }
        }
        return false;
    };
    let queued = false;
    const update = () => {
        queued = false;
        fab.classList.toggle('mr-wa-yield', document.activeElement !== fab && covers());
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    window.addEventListener('load', queue);
    document.addEventListener('focusin', queue);
    new MutationObserver(() => { targets = null; queue(); }).observe(document.body, { childList: true });
    queue();
})();
