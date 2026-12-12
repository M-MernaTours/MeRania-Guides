/*!
 * es-common.js — Shared Spanish UI interactions (/es/ only):
 *   1. Mobile navigation drawer with keyboard focus management & Escape handling
 *   2. Click-to-load Google Maps embed
 *   3. Homepage hero carousel with aria-live status announcements & reduced-motion support
 */
(function () {
    'use strict';

    /* 1. Mobile navigation drawer (matches /components.css .mr-nav.active & .mr-burger.open) */
    var hamburger = document.getElementById('hamburger');
    var nav = document.getElementById('nav-container');
    if (hamburger && nav) {
        function setMenu(open, returnFocus) {
            nav.classList.toggle('active', open);
            hamburger.classList.toggle('open', open);
            hamburger.setAttribute('aria-expanded', open ? 'true' : 'false');
            document.body.style.overflowY = open ? 'hidden' : '';
            if (open) {
                var tries = 0;
                var focusFirst = function () {
                    var firstLink = nav.querySelector('a');
                    if (!nav.classList.contains('active') || !firstLink) return;
                    firstLink.focus({ preventScroll: true });
                    if (document.activeElement !== firstLink && ++tries < 10) {
                        window.setTimeout(focusFirst, 30);
                    }
                };
                window.setTimeout(focusFirst, 0);
            } else if (returnFocus) {
                hamburger.focus();
            }
        }
        hamburger.addEventListener('click', function () {
            setMenu(!nav.classList.contains('active'), false);
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && nav.classList.contains('active')) {
                setMenu(false, true);
            }
        });
        nav.addEventListener('click', function (e) {
            if (e.target.closest('a') && nav.classList.contains('active')) {
                setMenu(false, false);
            }
        });
        document.addEventListener('focusin', function (e) {
            if (nav.classList.contains('active') && !nav.contains(e.target) && e.target !== hamburger) {
                setMenu(false, false);
            }
        });
    }

    /* 2. Click-to-load Google Maps is handled exclusively by /es/assets/cookie-consent-es.js */

    /* 3. Homepage hero carousel (runs only when .mr-home-slides exists) */
    var slides = document.querySelectorAll('.mr-home-slides .slide');
    var dots = document.querySelectorAll('.mr-home-dots .slider-dot');
    var prevBtn = document.getElementById('slider-prev');
    var nextBtn = document.getElementById('slider-next');
    var pauseBtn = document.getElementById('slider-pause');
    var statusEl = document.getElementById('slider-status');

    if (slides.length > 1) {
        var idx = 0;
        var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var paused = reducedMotion;
        var timer = null;

        function updatePauseBtn() {
            if (!pauseBtn) return;
            pauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
            pauseBtn.setAttribute('aria-label', paused ? 'Reanudar presentación' : 'Pausar presentación');
            pauseBtn.textContent = paused ? '\u25B6' : '\u275A\u275A';
        }

        function goTo(nextIdx, announce) {
            idx = (nextIdx + slides.length) % slides.length;
            for (var i = 0; i < slides.length; i++) {
                var active = i === idx;
                slides[i].classList.toggle('active', active);
                slides[i].setAttribute('aria-hidden', active ? 'false' : 'true');
            }
            for (var j = 0; j < dots.length; j++) {
                var isCur = j === idx;
                dots[j].classList.toggle('active', isCur);
                if (isCur) {
                    dots[j].setAttribute('aria-current', 'true');
                } else {
                    dots[j].removeAttribute('aria-current');
                }
            }
            if (announce && statusEl) {
                statusEl.textContent = 'Imagen ' + (idx + 1) + ' de ' + slides.length;
            }
        }

        function startTimer() {
            stopTimer();
            if (paused || document.hidden) return;
            timer = window.setInterval(function () {
                goTo(idx + 1, false);
            }, 4500);
        }

        function stopTimer() {
            if (timer) {
                window.clearInterval(timer);
                timer = null;
            }
        }

        if (prevBtn) prevBtn.addEventListener('click', function () { goTo(idx - 1, true); startTimer(); });
        if (nextBtn) nextBtn.addEventListener('click', function () { goTo(idx + 1, true); startTimer(); });
        for (var d = 0; d < dots.length; d++) {
            (function (k) {
                dots[k].addEventListener('click', function () { goTo(k, true); startTimer(); });
            })(d);
        }
        if (pauseBtn) {
            pauseBtn.addEventListener('click', function () {
                paused = !paused;
                updatePauseBtn();
                if (paused) stopTimer(); else startTimer();
            });
        }
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) stopTimer(); else startTimer();
        });

        updatePauseBtn();
        goTo(0, false);
        startTimer();
    }
})();
