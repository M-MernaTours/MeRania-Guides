/*!
 * Spanish-localized region-aware cookie consent, Google Consent Mode v2 (basic implementation)
 * and contact-link measurement for mmernaguide.info (/es/). No dependencies, no external CMP.
 *
 * Isolated Spanish counterpart to /cookie-consent.js?v=4. Preserves identical GA4 ID,
 * localStorage key ("mr_cookie_consent"), schema version, retention, regional allowlist,
 * Global Privacy Control handling, advertising restrictions, production/automation guards,
 * and conversion event names so EN and ES share one seamless consent record.
 */
(function () {
  'use strict';

  var GA_ID = 'G-JPLZ6FQMWQ';
  var STORAGE_KEY = 'mr_cookie_consent';
  var SCHEMA_VERSION = 1;        // bump to ask every visitor again (e.g. new categories or tools)
  var RETENTION_DAYS = 182;      // about six months
  var POLICY_HREF = '/es/politica-de-privacidad/';
  // Countries where Analytics runs by default with an opt-out (ISO 3166-1 alpha-2): United
  // States and its territories, Australia, New Zealand. Every other country (including Spain
  // and Latin America outside PR) is treated as requiring prior consent until assessed.
  var AUTO_ANALYTICS_REGIONS = 'US PR GU VI AS MP UM AU NZ'.split(' ');
  // true: show the consent banner outside AUTO_ANALYTICS_REGIONS and when the country is
  // unknown (not when the browser sends GPC).
  var SHOW_BANNER_FOR_CONSENT = true;
  // Explicit whatsapp_click event kept off to match root script and avoid double counting.
  var SEND_WHATSAPP_EVENT = false;
  // Load Google tag only on production hostname and never in automated test browsers.
  var PRODUCTION_HOSTS = ['mmernaguide.info'];
  var MEASURE = PRODUCTION_HOSTS.indexOf(location.hostname) !== -1 && navigator.webdriver !== true;
  var TRACE_URL = '/cdn-cgi/trace';   // Cloudflare edge endpoint on this proxied site
  var TRACE_TIMEOUT_MS = 2500;

  var w = window, d = document;
  w.dataLayer = w.dataLayer || [];
  if (typeof w.gtag !== 'function') { w.gtag = function () { w.dataLayer.push(arguments); }; }

  var state = { analytics: false, advertising: false, decided: false };
  var autoActive = false;     // Analytics running by regional default (never stored as consent)
  var GPC = navigator.globalPrivacyControl === true;   // Global Privacy Control signal
  var gpcOverride = false;    // a stored acceptance is not applied because of GPC
  var bannerNeeded = false;   // true only outside the allowlist or when the country is unknown
  var gaLoaded = false, cssPromise = null;
  var banner = null, dialog = null, lastFocus = null;

  /* ---------- storage ---------- */
  function readChoice() {
    try {
      var raw = w.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var c = JSON.parse(raw);
      var now = Date.now();
      if (!c || c.v !== SCHEMA_VERSION || typeof c.ts !== 'number' ||
          c.ts > now + 864e5 || now - c.ts > RETENTION_DAYS * 864e5) {
        w.localStorage.removeItem(STORAGE_KEY);
        return null;
      }
      return { analytics: c.analytics === true, advertising: false, gpc: c.gpc === true };
    } catch (e) { return null; }
  }
  function writeChoice(c) {
    try {
      w.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        v: SCHEMA_VERSION, ts: Date.now(), analytics: !!c.analytics, advertising: false, gpc: GPC
      }));
    } catch (e) { /* storage blocked: the choice applies to this page only */ }
  }

  /* ---------- cookies set by Google tags ---------- */
  var GA_COOKIE = /^(_ga|_ga_[A-Za-z0-9]+|_gid|_gat(_.*)?)$/;
  var ADS_COOKIE = /^(_gcl_[A-Za-z0-9_]+|_gac_.+)$/;
  function deleteCookies(pattern) {
    var host = location.hostname, parts = host.split('.'), domains = [''];
    for (var i = 0; i < parts.length - 1; i++) {
      var dom = parts.slice(i).join('.');
      domains.push(';domain=' + dom, ';domain=.' + dom);
    }
    d.cookie.split(';').forEach(function (pair) {
      var name = pair.split('=')[0].trim();
      if (!name || !pattern.test(name)) return;
      domains.forEach(function (dm) {
        d.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/' + dm;
      });
    });
  }

  /* ---------- Google tag ---------- */
  function consentParams(c) {
    return {
      analytics_storage: c.analytics ? 'granted' : 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied'
    };
  }
  function loadGoogleTag() {
    if (gaLoaded || !MEASURE) return;
    if (isNotFoundPage()) return;   // not-found page: its URL is visitor-typed text, so nothing is sent (Phase 19C)
    gaLoaded = true;
    w['ga-disable-' + GA_ID] = false;
    var s = d.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    d.head.appendChild(s);
    w.gtag('js', new Date());
    w.gtag('config', GA_ID, {
      allow_google_signals: false, allow_ad_personalization_signals: false,
      page_location: cleanPageLocation(), page_referrer: cleanReferrer(),
      page_type: pageType(), page_language: pageLanguage(), tour_slug: tourSlug()
    });
  }
  function apply(c, isChange) {
    var prev = { analytics: state.analytics, advertising: state.advertising };
    state.analytics = !!c.analytics;
    state.advertising = false;

    if (state.analytics) {
      w.gtag('consent', 'update', consentParams(state));
      w.gtag('set', 'ads_data_redaction', true);
      loadGoogleTag();
      deleteCookies(ADS_COOKIE);
      return;
    }
    var reload = false;
    if (gaLoaded) {
      w['ga-disable-' + GA_ID] = true;
      w.gtag('consent', 'update', consentParams(state));
      reload = isChange && prev.analytics;
    }
    deleteCookies(GA_COOKIE);
    deleteCookies(ADS_COOKIE);
    if (reload) {
      setTimeout(function () { deleteCookies(GA_COOKIE); deleteCookies(ADS_COOKIE); location.reload(); }, 150);
    }
  }

  function decide(c) {
    state.decided = true;
    writeChoice(c);
    apply(c, true);
    hideBanner();
  }

  /* ---------- UI (Spanish) ---------- */
  var CSS = ".mrcc-banner,.mrcc-dialog{--mrcc-gold:#C5A059;--mrcc-bg:#0b0b0b;--mrcc-text:#e8e8e8;font-family:'Poppins',Arial,sans-serif;color:var(--mrcc-text);box-sizing:border-box}.mrcc-banner *,.mrcc-dialog *{box-sizing:border-box}.mrcc-banner[hidden]{display:none !important}.mrcc-banner{position:fixed;left:0;right:0;bottom:0;z-index:4000;width:100%;max-width:none;max-height:calc(100vh - 48px);overflow-y:auto;background:var(--mrcc-bg);border-top:1px solid var(--mrcc-gold);padding:12px 24px;box-shadow:0 -8px 28px rgba(0,0,0,0.65);display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 24px;align-items:center}.mrcc-banner .mrcc-title{grid-column:1;margin:0 0 2px}.mrcc-banner .mrcc-text{grid-column:1;margin:0 0 2px}.mrcc-banner .mrcc-small{grid-column:1;margin:0}.mrcc-banner .mrcc-actions{grid-column:2;grid-row:1 / span 3;display:flex;flex-wrap:wrap;gap:8px;margin:0;align-items:center;justify-content:flex-end;max-width:460px}.mrcc-title{font-family:'Playfair Display',Georgia,serif;font-weight:700;color:var(--mrcc-gold);font-size:1.15rem;line-height:1.25;margin:0 0 10px;letter-spacing:0;text-transform:none;text-align:left}.mrcc-text{margin:0 0 12px;font-size:0.86rem;line-height:1.5;color:var(--mrcc-text);text-align:left}.mrcc-small{font-size:0.82rem}.mrcc-banner a,.mrcc-dialog a{color:var(--mrcc-gold);text-decoration:underline}.mrcc-banner a:hover,.mrcc-dialog a:hover{color:#e3c47e}.mrcc-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:6px}.mrcc-btn{flex:1 1 135px;min-height:44px;padding:10px 14px;border-radius:4px;border:2px solid var(--mrcc-gold);font-family:'Poppins',Arial,sans-serif;font-size:0.88rem;font-weight:600;line-height:1.2;cursor:pointer;text-transform:none;letter-spacing:0}.mrcc-btn-main{background:var(--mrcc-gold);color:#000}.mrcc-btn-main:hover{background:#d8b874;border-color:#d8b874}.mrcc-btn-alt{background:transparent;color:var(--mrcc-gold);flex-basis:100%}.mrcc-btn-alt:hover{background:rgba(197,160,89,0.12)}.mrcc-btn:focus-visible,.mrcc-close:focus-visible,.mrcc-switch:focus-visible,.mrcc-banner a:focus-visible,.mrcc-dialog a:focus-visible{outline:3px solid #fff;outline-offset:2px}.mrcc-dialog{position:fixed;inset:0;margin:auto;height:fit-content;width:560px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);padding:0;background:var(--mrcc-bg);border:1px solid var(--mrcc-gold);border-radius:8px;overflow-y:auto}.mrcc-dialog::backdrop{background:rgba(0,0,0,0.7)}.mrcc-dialog-inner{position:relative;padding:26px 24px 20px}.mrcc-dialog .mrcc-title{padding-right:44px}.mrcc-close{position:absolute;top:12px;right:12px;width:44px;height:44px;background:transparent;border:1px solid #8a8a8a;border-radius:50%;color:#fff;font-size:1.6rem;line-height:1;cursor:pointer}.mrcc-close:hover{border-color:var(--mrcc-gold);color:var(--mrcc-gold)}.mrcc-cat{border-top:1px solid #2a2a2a;padding:14px 0 4px}.mrcc-cat-head{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:6px}.mrcc-cat-title{font-weight:600;color:#fff;font-size:1rem;cursor:pointer}.mrcc-always{color:var(--mrcc-gold);font-size:0.85rem;font-weight:600;white-space:nowrap}.mrcc-cat-desc{margin:0 0 8px;font-size:0.86rem;line-height:1.6;color:#cfcfcf}.mrcc-note{min-height:0;margin:6px 0 10px;font-size:0.86rem;color:#f0d48a}.mrcc-note:empty{margin:0}.mrcc-switch{-webkit-appearance:none;appearance:none;flex:0 0 auto;position:relative;width:52px;height:28px;margin:0;border-radius:28px;background:#444;border:2px solid #8a8a8a;cursor:pointer;transition:background 0.2s}.mrcc-switch::after{content:'';position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:#fff;transition:transform 0.2s}.mrcc-switch:checked{background:var(--mrcc-gold);border-color:var(--mrcc-gold)}.mrcc-switch:checked::after{transform:translateX(24px);background:#000}@media (max-width:960px){.mrcc-banner{display:block;left:10px;right:10px;width:auto;border:1px solid var(--mrcc-gold);border-radius:8px;bottom:calc(92px + env(safe-area-inset-bottom,0px));max-height:calc(100vh - 112px);padding:16px 16px 14px}.mrcc-banner .mrcc-actions{margin-top:10px;max-width:none;justify-content:stretch}.mrcc-title{font-size:1.15rem;margin-bottom:6px}.mrcc-text{font-size:0.86rem;line-height:1.5;margin-bottom:8px}.mrcc-actions{gap:8px}.mrcc-btn{flex-basis:120px;min-height:44px;padding:8px 10px;font-size:0.86rem}.mrcc-dialog-inner{padding:20px 16px 16px}}@media (max-height:500px) and (min-width:600px){.mrcc-banner{bottom:0;left:0;right:0;max-height:calc(100vh - 20px)}}@media (prefers-reduced-motion:reduce){.mrcc-switch,.mrcc-switch::after{transition:none}}";
  function loadCss() {
    if (!cssPromise) {
      var st = d.createElement('style');
      st.id = 'mrcc-style';
      st.textContent = CSS;
      d.head.appendChild(st);
      cssPromise = Promise.resolve();
    }
    return cssPromise;
  }
  function el(tag, attrs, html) {
    var e = d.createElement(tag);
    for (var k in attrs) { if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]); }
    if (html != null) e.innerHTML = html;
    return e;
  }

  function buildBanner() {
    banner = el('section', { 'class': 'mrcc-banner', 'aria-labelledby': 'mrcc-banner-title', hidden: '' },
      '<h2 id="mrcc-banner-title" class="mrcc-title">Tu privacidad importa</h2>' +
      '<p class="mrcc-text">Nos gustaría usar cookies de Google Analytics para entender cómo utilizan los visitantes nuestro sitio web. No usamos cookies de publicidad ni de remarketing. Puedes aceptar, rechazar o gestionar tus preferencias.</p>' +
      '<p class="mrcc-text mrcc-small"><a href="' + POLICY_HREF + '">Leer nuestra Política de privacidad</a></p>' +
      '<div class="mrcc-actions">' +
        '<button type="button" class="mrcc-btn mrcc-btn-main" data-mrcc="accept">Aceptar todo</button>' +
        '<button type="button" class="mrcc-btn mrcc-btn-main" data-mrcc="reject">Rechazar todo</button>' +
        '<button type="button" class="mrcc-btn mrcc-btn-alt" data-mrcc="manage">Gestionar preferencias</button>' +
      '</div>');
    banner.addEventListener('click', onAction);
    d.body.insertBefore(banner, d.body.firstChild);
  }
  function showBanner() {
    loadCss().then(function () {
      if (state.decided) return;
      if (!banner) buildBanner();
      banner.hidden = false;
    });
  }
  function hideBanner() { if (banner) banner.hidden = true; }

  function category(id, title, desc) {
    return '<div class="mrcc-cat">' +
      '<div class="mrcc-cat-head">' +
        '<label class="mrcc-cat-title" for="mrcc-' + id + '">' + title + '</label>' +
        '<input type="checkbox" class="mrcc-switch" id="mrcc-' + id + '" aria-describedby="mrcc-' + id + '-desc">' +
      '</div>' +
      '<p class="mrcc-cat-desc" id="mrcc-' + id + '-desc">' + desc + '</p></div>';
  }

  function buildDialog() {
    dialog = el('dialog', { 'class': 'mrcc-dialog', 'aria-labelledby': 'mrcc-dialog-title' },
      '<div class="mrcc-dialog-inner">' +
      '<button type="button" class="mrcc-close" data-mrcc="close" aria-label="Cerrar preferencias de cookies">&times;</button>' +
      '<h2 id="mrcc-dialog-title" class="mrcc-title">Preferencias de cookies</h2>' +
      '<p class="mrcc-text">Elige si podemos usar Google Analytics. Puedes cambiar o retirar tu elección en cualquier momento desde «Configuración de cookies» en el pie de página. La medición publicitaria y el remarketing están desactivados para todos los visitantes.</p>' +
      '<div class="mrcc-cat">' +
        '<div class="mrcc-cat-head"><span class="mrcc-cat-title" id="mrcc-essential">Esenciales</span><span class="mrcc-always">Siempre activas</span></div>' +
        '<p class="mrcc-cat-desc">Necesarias para que el sitio web funcione y para recordar tu elección de cookies. Tu preferencia se guarda en el almacenamiento local de tu navegador y no contiene identificadores personales.</p>' +
      '</div>' +
      category('analytics', 'Analítica',
        'Nos permite usar Google Analytics para entender cómo utilizan los visitantes nuestro sitio web, incluidos los clics en enlaces de contacto de WhatsApp, teléfono y correo electrónico. En los enlaces de teléfono y correo electrónico registramos solo el tipo de enlace y en qué parte de la página aparece, nunca el número de teléfono ni la dirección de correo. Google puede establecer cookies como _ga.') +
      '<p class="mrcc-note" id="mrcc-gpc-note" role="status"></p>' +
      '<div class="mrcc-actions">' +
        '<button type="button" class="mrcc-btn mrcc-btn-main" data-mrcc="accept">Aceptar todo</button>' +
        '<button type="button" class="mrcc-btn mrcc-btn-main" data-mrcc="reject">Rechazar todo</button>' +
        '<button type="button" class="mrcc-btn mrcc-btn-alt" data-mrcc="save">Guardar preferencias</button>' +
      '</div>' +
      '<p class="mrcc-text mrcc-small">Más detalles: <a href="' + POLICY_HREF + '#section-14">Política de privacidad, Opciones de cookies</a></p>' +
      '</div>');
    dialog.addEventListener('click', function (e) {
      if (e.target === dialog) { closeDialog(); return; }
      onAction(e);
    });
    dialog.addEventListener('cancel', function (e) { e.preventDefault(); closeDialog(); });
    d.body.appendChild(dialog);
  }

  function openDialog() {
    lastFocus = d.activeElement;
    loadCss().then(function () {
      if (!dialog) buildDialog();
      d.getElementById('mrcc-analytics').checked = state.analytics;
      d.getElementById('mrcc-gpc-note').textContent = (GPC && !state.analytics) ?
        'Tu navegador está enviando una señal de Control de Privacidad Global (GPC), por lo que Google Analytics está desactivado' +
        (gpcOverride ? ', incluido el permiso que otorgaste anteriormente' : '') +
        '. Si activas Analítica y guardas, o seleccionas «Aceptar todo», trataremos esa decisión como tu elección personal para este sitio web mientras la señal esté activa.' : '';
      if (banner) banner.hidden = true;
      if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
      else { dialog.setAttribute('open', ''); }
      d.getElementById('mrcc-analytics').focus();
    });
  }
  function closeDialog() {
    if (!dialog) return;
    if (typeof dialog.close === 'function' && dialog.open) dialog.close(); else dialog.removeAttribute('open');
    if (!state.decided && bannerNeeded) { if (banner) banner.hidden = false; else showBanner(); }
    var target = lastFocus && d.contains(lastFocus) && lastFocus !== d.body ? lastFocus : null;
    if (!target && banner && !banner.hidden) target = banner.querySelector('[data-mrcc="manage"]');
    if (target) target.focus();
  }

  function onAction(e) {
    var b = e.target.closest ? e.target.closest('[data-mrcc]') : null;
    if (!b) return;
    var act = b.getAttribute('data-mrcc');
    if (act === 'manage') { openDialog(); return; }
    if (act === 'close') { closeDialog(); return; }
    var c = act === 'accept' ? { analytics: true, advertising: false }
          : act === 'reject' ? { analytics: false, advertising: false }
          : { analytics: d.getElementById('mrcc-analytics').checked, advertising: false };
    if (act === 'save' && autoActive && c.analytics) {
      closeDialog();
      return;
    }
    autoActive = false;
    decide(c);
    if (dialog && dialog.open) closeDialog();
  }

  /* ---------- footer "Configuración de cookies" controls ---------- */
  function isSettingsControl(t) { return t && t.closest ? t.closest('[data-cookie-settings]') : null; }
  d.addEventListener('click', function (e) {
    if (isSettingsControl(e.target)) { e.preventDefault(); openDialog(); }
  });
  d.addEventListener('keydown', function (e) {
    var c = isSettingsControl(e.target);
    if (c && (e.key === ' ' || e.key === 'Spacebar')) { e.preventDefault(); openDialog(); }
  });

  /* ---------- click-to-load embeds (e.g. Google Maps) ---------- */
  d.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-embed-load]') : null;
    if (!btn) return;
    var box = btn.closest('[data-embed-src]');
    if (!box || !box.parentNode) return;
    var fallbackLink = box.querySelector('.mr-map-fallback');
    var fallbackHref = fallbackLink ? fallbackLink.href : 'https://www.google.com/maps?cid=5744728708612786011';
    var f = d.createElement('iframe');
    f.src = box.getAttribute('data-embed-src');
    f.title = box.getAttribute('data-embed-title') || '';
    f.setAttribute('loading', 'lazy');
    f.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
    f.setAttribute('allowfullscreen', '');
    f.addEventListener('error', function () {
      if (!f.parentNode) return;
      var fb = d.createElement('div');
      fb.className = 'mr-map-consent';
      fb.setAttribute('role', 'status');
      fb.setAttribute('data-embed-fallback', '');
      var msg = d.createElement('p');
      msg.textContent = 'No se pudo cargar el mapa interactivo de Google Maps en este momento.';
      var link = d.createElement('a');
      link.className = 'mr-map-fallback';
      link.href = fallbackHref;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Abrir ubicación en Google Maps';
      fb.appendChild(msg);
      fb.appendChild(link);
      f.parentNode.replaceChild(fb, f);
    });
    box.parentNode.replaceChild(f, box);
    f.setAttribute('tabindex', '0');
    f.focus();
  });

  /* ---------- click-to-load TripAdvisor badge ---------- */
  var TA_TIMEOUT_MS = 15000;
  function pageLoaded() {
    var nav = w.performance && performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
    return nav ? nav.loadEventEnd > 0 : d.readyState === 'complete';
  }
  function showBadgeFallback(box, profileHref) {
    box.setAttribute('data-click-load-state', 'failed');
    if (box.querySelector('[data-click-load-fallback]')) return;
    var p = d.createElement('p');
    p.className = 'ta-note';
    p.setAttribute('role', 'status');
    p.setAttribute('data-click-load-fallback', '');
    p.appendChild(d.createTextNode('La insignia de Tripadvisor no se pudo cargar en este momento. '));
    if (profileHref) {
      var a = d.createElement('a');
      a.className = 'ta-profile-link';
      a.href = profileHref;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'Ver nuestro perfil en Tripadvisor';
      p.appendChild(a);
    }
    box.appendChild(p);
  }
  var TA_LINK_NAME = 'Egyptian Tour Guide – Merna & Rania en Tripadvisor (se abre en una nueva pestaña)';
  function linkName(a) {
    if ((a.getAttribute('aria-label') || '').trim() || a.textContent.trim()) return true;
    return [].some.call(a.querySelectorAll('img'), function (i) { return (i.getAttribute('alt') || '').trim(); });
  }
  function enhanceBadge(box, profileHref, focusWasInBox) {
    var links = box.querySelectorAll('a[href]');
    [].forEach.call(links, function (a) { if (!linkName(a)) a.setAttribute('aria-label', TA_LINK_NAME); });
    var active = d.activeElement;
    if (focusWasInBox && (!active || active === d.body || !d.documentElement.contains(active))) {
      var main = [].filter.call(links, function (a) { return a.href === profileHref; })[0] || links[0];
      if (main) main.focus({ preventScroll: true });
    }
  }
  function loadBadge(box, src, profileHref) {
    var desc = Object.getOwnPropertyDescriptor(w, 'onload');
    var hook = !!(desc && desc.configurable && desc.get && desc.set) && pageLoaded();
    var original = hook ? desc.get.call(w) : null;
    var handler = null, pending = 0, done = false, timer = null, observer = null, hooked = false;

    function finish() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (observer) observer.disconnect();
      if (hooked) {
        try { Object.defineProperty(w, 'onload', desc); desc.set.call(w, original); } catch (err) { /* keep going */ }
      }
    }
    function render(force) {
      if (done || !handler || (pending > 0 && !force)) return;
      var fn = handler;
      finish();
      var focusWasInBox = box.contains(d.activeElement);
      try { fn.call(w); box.setAttribute('data-click-load-state', 'loaded'); } catch (err) { showBadgeFallback(box, profileHref); return; }
      enhanceBadge(box, profileHref, focusWasInBox);
    }
    function fail() { finish(); showBadgeFallback(box, profileHref); }
    function track(el) {
      pending++;
      var settled = false;
      function settle(ok) {
        if (settled) return;
        settled = true;
        pending--;
        if (!ok && !handler) { fail(); return; }
        setTimeout(render, 0);
      }
      el.addEventListener('load', function () { settle(true); });
      el.addEventListener('error', function () { settle(false); });
    }

    try {
      if (hook) {
        Object.defineProperty(w, 'onload', {
          configurable: true,
          enumerable: desc.enumerable,
          get: function () { return handler; },
          set: function (v) { handler = typeof v === 'function' ? v : null; setTimeout(render, 0); }
        });
        hooked = true;
        if (w.MutationObserver) {
          observer = new MutationObserver(function (list) {
            list.forEach(function (m) {
              Array.prototype.forEach.call(m.addedNodes, function (n) {
                if (n.nodeType !== 1) return;
                if ((n.tagName === 'SCRIPT' && n.src) || (n.tagName === 'LINK' && /stylesheet/i.test(n.rel) && n.href)) track(n);
              });
            });
          });
          observer.observe(d.documentElement, { childList: true, subtree: true });
        }
      }

      var s = d.createElement('script');
      s.async = true;
      s.src = src;
      s.setAttribute('data-loadtrk', '');
      s.onload = function () { this.loadtrk = true; };
      if (hook) {
        timer = setTimeout(function () { if (handler) render(true); else fail(); }, TA_TIMEOUT_MS);
      } else {
        s.addEventListener('error', function () { showBadgeFallback(box, profileHref); });
        var lastFocusInBox = false;
        var trackFocus = function (e) { lastFocusInBox = box.contains(e.target); };
        d.addEventListener('focusin', trackFocus);
        w.addEventListener('load', function () {
          setTimeout(function () {
            d.removeEventListener('focusin', trackFocus);
            if (box.querySelector('[data-click-load-fallback]')) return;
            enhanceBadge(box, profileHref, lastFocusInBox || box.contains(d.activeElement));
          }, 0);
        });
      }
      box.appendChild(s);
    } catch (err) {
      fail();
    }
  }
  d.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-click-load-btn]') : null;
    if (!btn) return;
    var box = btn.closest('[data-click-load]');
    var tpl = box && box.querySelector('template');
    if (!tpl || box.hasAttribute('data-click-load-started')) return;
    box.setAttribute('data-click-load-started', '');
    box.setAttribute('data-click-load-state', 'loading');
    var profile = box.querySelector('.ta-profile-link');
    var profileHref = profile ? profile.href : '';
    var frag = d.importNode(tpl.content, true);
    var focusTarget = frag.querySelector('a[href]');
    box.innerHTML = '';
    box.appendChild(frag);
    var src = box.getAttribute('data-script-src');
    if (src) loadBadge(box, src, profileHref);
    if (focusTarget) focusTarget.focus();
  });

  /* ---------- Phone / email link measurement (SEND_WHATSAPP_EVENT = false) ---------- */
  // Preserves exact GA4 event names ("phone_click", "email_click") and parameter schema.
  // Explicit verified classification map for all 51 canonical /es/ routes (no overlapping prefix rules).
  var ES_PAGE_TYPES = {
    '/es/': 'home',
    '/es/tours/': 'hub',
    '/es/excursiones-un-dia/': 'hub',
    '/es/que-hacer-en-el-cairo/': 'hub',
    '/es/itinerarios/': 'hub',
    '/es/guia-de-viaje/': 'hub',
    '/es/piramides-giza-gran-museo-egipcio/': 'tour',
    '/es/tour-privado-piramides-giza-esfinge/': 'tour',
    '/es/tour-privado-gran-museo-egipcio/': 'tour',
    '/es/tour-escala-el-cairo/': 'tour',
    '/es/excursiones-desde-hurghada/': 'tour',
    '/es/tour-luxor-orilla-este/': 'tour',
    '/es/tour-luxor-orilla-oeste/': 'tour',
    '/es/tour-menfis-saqqara-dahshur/': 'tour',
    '/es/cairo-islamico-copto/': 'tour',
    '/es/tour-museo-egipcio-nmec/': 'tour',
    '/es/excursion-alejandria-desde-el-cairo/': 'tour',
    '/es/excursion-fayum-safari-desierto/': 'tour',
    '/es/tour-ciudad-basura-iglesia-cueva/': 'tour',
    '/es/tour-bazar-jan-el-jalili/': 'tour',
    '/es/paseo-faluca-nilo-el-cairo/': 'tour',
    '/es/paseo-camello-piramides-giza/': 'tour',
    '/es/tour-quad-piramides-giza/': 'tour',
    '/es/itinerario-2-tours-el-cairo/': 'itinerary',
    '/es/itinerario-3-dias-el-cairo/': 'itinerary',
    '/es/itinerario-4-tours-el-cairo/': 'itinerary',
    '/es/itinerario-5-dias-el-cairo-luxor/': 'itinerary',
    '/es/guias-mujeres-egipto/': 'service',
    '/es/tours-privados-familias-egipto/': 'service',
    '/es/transporte-privado-egipto/': 'service',
    '/es/nosotros/': 'company',
    '/es/reservas-y-politicas/': 'company',
    '/es/opiniones/': 'company',
    '/es/contacto/': 'company',
    '/es/politica-de-privacidad/': 'company',
    '/es/guia-piramides-giza-gran-museo-egipcio/': 'blog_article',
    '/es/gran-museo-egipcio-vs-museo-egipcio/': 'blog_article',
    '/es/cuanto-cuesta-guia-privado-egipto/': 'blog_article',
    '/es/vale-la-pena-guia-privado-egipto/': 'blog_article',
    '/es/que-ver-en-luxor-guia/': 'blog_article',
    '/es/viajar-a-egipto-con-ninos/': 'blog_article',
    '/es/consejos-seguridad-viajar-egipto/': 'blog_article',
    '/es/cuantos-dias-en-el-cairo/': 'blog_article',
    '/es/entrar-gran-piramide-giza/': 'blog_article',
    '/es/mejor-epoca-para-viajar-a-egipto/': 'blog_article',
    '/es/que-hacer-en-el-cairo-guia/': 'blog_article',
    '/es/que-ver-en-alejandria-un-dia/': 'blog_article',
    '/es/guia-safari-fayum-wadi-el-hitan/': 'blog_article',
    '/es/que-ver-en-egipto-guia/': 'blog_article',
    '/es/crucero-con-cena-nilo-el-cairo/': 'tour',
    '/es/paseo-en-globo-luxor/': 'tour'
  };
  function pageType() {
    var p = (location.pathname || '/es/').replace(/index\.html$/, '');
    if (p.charAt(p.length - 1) !== '/') p += '/';
    if (Object.prototype.hasOwnProperty.call(ES_PAGE_TYPES, p)) return ES_PAGE_TYPES[p];
    return 'tour';
  }

  // ---- Page context for GA4 (Phase 19C) ----
  // Sent through the single config call, so every GA4 event (and the Ads conversion ping
  // that GA4 forwards for key events) uses these values instead of the raw browser URL.
  // Data minimisation, not a guarantee: free text that does not look like an email address
  // or phone number (for example a name typed into a campaign value) cannot be detected.
  function pageLanguage() {
    var l = (d.documentElement.getAttribute('lang') || '').slice(0, 2).toLowerCase();
    return l === 'es' ? 'es' : 'en';
  }
  function decodeAll(v) {           // undo repeated percent-encoding (at most 3 rounds)
    for (var i = 0; i < 3; i++) {
      var n;
      try { n = decodeURIComponent(String(v).replace(/\+/g, ' ')); } catch (e) { break; }
      if (n === v) break;
      v = n;
    }
    return String(v);
  }
  // Email-like: any "@" (also full-width) after decoding. Phone-like: 9 or more digits,
  // optionally separated by spaces, dots, dashes, slashes or brackets, with or without "+".
  var PHONE_LIKE = /\d(?:[\s().\/-]*\d){8,}/;
  function looksPersonal(v) {
    v = decodeAll(v);
    return /[@\uFF20]/.test(v) || PHONE_LIKE.test(v);
  }
  var UTM_KEYS = /^utm_(source|medium|campaign|term|content|id)$/;
  var CLICK_KEYS = /^(gclid|gbraid|wbraid|dclid)$/;
  function cleanParam(k, v) {
    if (CLICK_KEYS.test(k)) return /^[A-Za-z0-9_-]{1,256}$/.test(v) ? v : null;
    if (k === 'utm_id' && /^\d{1,20}$/.test(v)) return v;   // numeric campaign IDs
    v = decodeAll(v);
    return v.length <= 150 && !looksPersonal(v) ? v : null;
  }
  // The not-found page (the only noindex page that loads this script) is served at whatever
  // URL was requested. Google tags also read that raw URL directly (e.g. the Ads "top" field),
  // which page_location cannot override, so the Google tag is not loaded there at all.
  function isNotFoundPage() {
    return !!d.querySelector('meta[name="robots"][content*="noindex"]');
  }
  function cleanPath(p) {
    return p.split('/').map(function (s) { return s && looksPersonal(s) ? '(redacted)' : s; }).join('/');
  }
  // Origin + cleaned path + only campaign and click-ID parameters (first occurrence of each,
  // values checked); the fragment and every other parameter are dropped.
  function cleanPageLocation() {
    try {
      var u = new URL(location.href), o = [], seen = {};
      u.search.replace(/^\?/, '').split('&').forEach(function (pair) {
        if (!pair) return;
        var i = pair.indexOf('='), k = decodeAll(i < 0 ? pair : pair.slice(0, i)).toLowerCase();
        if ((!UTM_KEYS.test(k) && !CLICK_KEYS.test(k)) || seen[k]) return;
        seen[k] = true;
        var v = cleanParam(k, i < 0 ? '' : pair.slice(i + 1));
        if (v) o.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
      });
      return u.origin + cleanPath(u.pathname) + (o.length ? '?' + o.join('&') : '');
    } catch (e) { return location.origin + '/'; }
  }
  // The 107 canonical pages: an internal referrer keeps its path only if it is one of these.
  var KNOWN_PATHS = ' ' +
    '/ /about/ /contact/ /process-policies/ /privacy-policy/ /egypt-tour-reviews/ ' +
    '/transportation/ /tours/ /female-tour-guides-egypt/ /family-private-tours-egypt/ /day-tours/ ' +
    '/itineraries/ /things-to-do-in-cairo/ /giza-gem/ /grand-egyptian-museum-private-tour/ ' +
    '/giza-pyramids-sphinx-private-tour/ /cairo-layover-tour/ /day-trips-from-hurghada/ ' +
    '/alexandria-day-tour/ /memphis-saqqara-dahshur/ /egyptian-museum-nmec-tour/ ' +
    '/garbage-city-cave-church-tour/ /islamic-coptic-cairo/ /fayoum-day-tour/ ' +
    '/camel-ride-pyramids/ /nile-felucca-ride/ /nile-dinner-cruise-cairo/ ' +
    '/khan-el-khalili-bazaar-tour/ /itinerary-2-tours/ /itinerary-3-days/ /itinerary-4-tours/ ' +
    '/itinerary-5-days-cairo-luxor/ /itinerary-8-days/ /itinerary-10-days/ /itinerary-12-days/ ' +
    '/itinerary-nile-cruise/ /giza-pyramids-quad-bike-tour/ /luxor-east-bank-tour/ ' +
    '/luxor-west-bank-tour/ /luxor-hot-air-balloon/ /blogs/ /post-pyramids-gem/ ' +
    '/post-fayoum-safari/ /post-alexandria-day/ /post-luxor-express/ /post-cairo-activities/ ' +
    '/post-safety-tips/ /post-best-time-to-visit-egypt/ /post-things-to-do-in-egypt/ ' +
    '/post-inside-great-pyramid/ /post-how-many-days-in-cairo/ ' +
    '/post-grand-egyptian-museum-vs-egyptian-museum/ /post-private-tour-guide-cost-egypt/ ' +
    '/post-egypt-with-kids/ /post-is-private-guide-worth-it-egypt/ ' +
    '/post-8-10-12-days-egypt-itinerary/ /es/ /es/cairo-islamico-copto/ ' +
    '/es/consejos-seguridad-viajar-egipto/ /es/contacto/ /es/crucero-con-cena-nilo-el-cairo/ ' +
    '/es/cuanto-cuesta-guia-privado-egipto/ /es/cuantos-dias-en-el-cairo/ ' +
    '/es/entrar-gran-piramide-giza/ /es/excursion-alejandria-desde-el-cairo/ ' +
    '/es/excursion-fayum-safari-desierto/ /es/excursiones-desde-hurghada/ /es/excursiones-un-dia/ ' +
    '/es/gran-museo-egipcio-vs-museo-egipcio/ /es/guia-de-viaje/ ' +
    '/es/guia-piramides-giza-gran-museo-egipcio/ /es/guia-safari-fayum-wadi-el-hitan/ ' +
    '/es/guias-mujeres-egipto/ /es/itinerario-2-tours-el-cairo/ /es/itinerario-3-dias-el-cairo/ ' +
    '/es/itinerario-4-tours-el-cairo/ /es/itinerario-5-dias-el-cairo-luxor/ /es/itinerarios/ ' +
    '/es/mejor-epoca-para-viajar-a-egipto/ /es/nosotros/ /es/opiniones/ ' +
    '/es/paseo-camello-piramides-giza/ /es/paseo-en-globo-luxor/ /es/paseo-faluca-nilo-el-cairo/ ' +
    '/es/piramides-giza-gran-museo-egipcio/ /es/politica-de-privacidad/ ' +
    '/es/que-hacer-en-el-cairo-guia/ /es/que-hacer-en-el-cairo/ /es/que-ver-en-alejandria-un-dia/ ' +
    '/es/que-ver-en-egipto-guia/ /es/que-ver-en-luxor-guia/ /es/reservas-y-politicas/ ' +
    '/es/tour-bazar-jan-el-jalili/ /es/tour-ciudad-basura-iglesia-cueva/ ' +
    '/es/tour-escala-el-cairo/ /es/tour-luxor-orilla-este/ /es/tour-luxor-orilla-oeste/ ' +
    '/es/tour-menfis-saqqara-dahshur/ /es/tour-museo-egipcio-nmec/ ' +
    '/es/tour-privado-gran-museo-egipcio/ /es/tour-privado-piramides-giza-esfinge/ ' +
    '/es/tour-quad-piramides-giza/ /es/tours-privados-familias-egipto/ /es/tours/ ' +
    '/es/transporte-privado-egipto/ /es/vale-la-pena-guia-privado-egipto/ ' +
    '/es/viajar-a-egipto-con-ninos/ ';
  // Referrer without query or fragment. External: origin only (enough for source attribution;
  // their paths can hold names that no pattern recognises). Internal: the path only when it is
  // a known canonical page, otherwise the origin (e.g. arriving from the not-found page).
  function cleanReferrer() {
    try {
      if (!d.referrer) return undefined;
      var r = new URL(d.referrer);
      if (!/^https?:$/.test(r.protocol)) return undefined;
      var p = r.pathname.replace(/index\.html$/, '');
      if (r.origin === location.origin && KNOWN_PATHS.indexOf(' ' + p + ' ') !== -1) return r.origin + p;
      return r.origin + '/';
    } catch (e) { return undefined; }
  }
  var WA_LINK = /^(https?:\/\/(wa\.me|api\.whatsapp\.com)\/|whatsapp:)/i;
  // tour_slug only for the tour and itinerary routes listed in ES_PAGE_TYPES.
  function tourSlug() {
    var p = location.pathname.replace(/index\.html$/, '');
    var t = Object.prototype.hasOwnProperty.call(ES_PAGE_TYPES, p) ? ES_PAGE_TYPES[p] : '';
    return t === 'tour' || t === 'itinerary' ? p.split('/')[2] : undefined;
  }
  var lastContact = { el: null, t: 0 };
  d.addEventListener('click', function (e) {
    if (!state.analytics || !gaLoaded) return;
    var a = e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '', method = null;
    if (!SEND_WHATSAPP_EVENT && WA_LINK.test(href)) {
      // Placement detail for each WhatsApp activation. Reporting only: NOT a key event and
      // never to be imported into Google Ads. The key event "whatsapp_click" stays the one
      // GA4 creates from the enhanced-measurement "click", which counts every activation,
      // so this event is deliberately not de-duplicated, to stay 1:1 with it.
      w.gtag('event', 'whatsapp_cta_context', {
        contact_method: 'whatsapp',
        cta_location: a.closest('.wa-float') ? 'floating_button' : a.closest('header, nav') ? 'header' : a.closest('footer') ? 'footer' : 'content'
      });
      return;
    }
    if (/^tel:/i.test(href)) method = 'phone';
    else if (SEND_WHATSAPP_EVENT && /^(https?:\/\/(wa\.me|api\.whatsapp\.com)\/|whatsapp:)/i.test(href)) method = 'whatsapp';
    else if (/^mailto:/i.test(href) || href.indexOf('/cdn-cgi/l/email-protection') !== -1) method = 'email';
    if (!method) return;
    var now = Date.now();
    if (lastContact.el === a && now - lastContact.t < 1000) return;
    lastContact = { el: a, t: now };
    var loc = a.closest('.wa-float') ? 'floating_button' : a.closest('header, nav') ? 'header' : a.closest('footer') ? 'footer' : 'content';
    w.gtag('event', method + '_click', {
      contact_method: method, cta_location: loc, page_type: pageType()
    });
  }, true);

  /* ---------- region ---------- */
  function detectCountry() {
    return new Promise(function (resolve) {
      if (typeof fetch !== 'function') { resolve(null); return; }
      var done = false, ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = setTimeout(function () { if (!done) { done = true; if (ctrl) ctrl.abort(); resolve(null); } }, TRACE_TIMEOUT_MS);
      fetch(TRACE_URL, { cache: 'no-store', credentials: 'omit', signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { return r.ok ? r.text() : ''; })
        .then(function (t) {
          var m = /^loc=([A-Z]{2})$/m.exec(t || '');
          var cc = m && m[1] !== 'XX' && m[1] !== 'T1' ? m[1] : null;
          if (!done) { done = true; clearTimeout(timer); resolve(cc); }
        })
        .catch(function () { if (!done) { done = true; clearTimeout(timer); resolve(null); } });
    });
  }

  /* ---------- start ---------- */
  var saved = readChoice();
  if (saved && GPC && saved.analytics && !saved.gpc) {
    state.decided = true;
    gpcOverride = true;
  } else if (saved) {
    state.decided = true;
    apply(saved, false);
  } else {
    detectCountry().then(function (cc) {
      if (state.decided) return;
      if (GPC) return;
      if (cc && AUTO_ANALYTICS_REGIONS.indexOf(cc) !== -1) {
        autoActive = true;
        apply({ analytics: true, advertising: false }, false);
      } else if (SHOW_BANNER_FOR_CONSENT) {
        bannerNeeded = true;
        showBanner();
      }
    });
  }
  if (location.hash === '#cookie-settings') openDialog();

  w.mrCookieConsent = { open: openDialog };
})();
