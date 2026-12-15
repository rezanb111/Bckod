// ==UserScript==
// @name         Bet Cap 1.2 USDT v3 (Hard Lock)
// @namespace    https://viayoo.com/g0aztn
// @version      0.3
// @description  Strict hard cap at 1.2 USDT – never allows higher amount under any condition
// @author       You
// @run-at       document-end
// @match        https://bc.game/*
// @match        https://*.bc.game/*
// @match        https://bc.fun/*
// @match        https://*.bc.fun/*
// @match        https://bc.app/*
// @match        https://*.bc.app/*
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const MAX_USDT = 1.2;
    const FIAT_PER_USDT = { IRRFIAT: 3000000 }; // ریال به ازای هر 1 تتر
    const LOCK_MS = 10000;
    const STOP_AHEAD = true;

    const prices = { USDT: { p: 1, t: Infinity } };
    const busy = {};
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const clean = s => String(s)
        .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
        .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
        .replace(/٫/g, '.')
        .replace(/[,٬\s]/g, '');

    // ---------- قیمت ارزها ----------
    function get(url, cb) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 8000);
        fetch(url, { signal: ctrl.signal })
            .then(r => r.json())
            .then(j => { clearTimeout(timer); cb(j); })
            .catch(() => { clearTimeout(timer); cb(null); });
    }

    function refresh(cur) {
        if (busy[cur]) return;
        busy[cur] = true;
        const done = p => {
            busy[cur] = false;
            if (p > 0) prices[cur] = { p, t: Date.now() };
        };
        get('https://api.binance.com/api/v3/ticker/price?symbol=' + cur + 'USDT', j => {
            const p = j && parseFloat(j.price);
            if (p > 0) return done(p);
            get('https://www.okx.com/api/v5/market/ticker?instId=' + cur + '-USDT', k => {
                done(k && k.data && k.data[0] ? parseFloat(k.data[0].last) : 0);
            });
        });
    }

    function capFor(cur) {
        if (cur in FIAT_PER_USDT) {
            const r = FIAT_PER_USDT[cur];
            return r > 0 ? MAX_USDT * r : 0;
        }
        const e = prices[cur];
        if (!e || Date.now() - e.t > 120000) refresh(cur);
        return e && e.p > 0 ? MAX_USDT / e.p : 0;
    }

    // ---------- پیدا کردن اجزای صفحه ----------
    function getBox() {
        const btn = document.querySelector('button[data-track="bet_amount_half"]');
        return btn ? btn.closest('.input') : null;
    }

    function getInput() {
        const box = getBox();
        return box ? box.querySelector('input') : null;
    }

    function autoButtons() {
        return [...document.querySelectorAll('button')].filter(b =>
            b.offsetParent &&
            !b.dataset.track &&
            (/خودکار/.test(b.textContent) || /^\s*(توقف|متوقف کردن|stop)/i.test(b.textContent))
        );
    }

    function autoRunning() {
        return autoButtons().some(b => !/شروع|start/i.test(b.textContent));
    }

    function stopAuto() {
        autoButtons().forEach(b => {
            if (!/شروع|start/i.test(b.textContent)) b.click();
        });
    }

    function lossGrowth() {
        const tabs = [...document.querySelectorAll('button[data-track="autobet_on_lose"]')];
        const sel = tabs.find(t => t.getAttribute('aria-selected') === 'true' || t.getAttribute('data-state') === 'active');
        if (!sel || !/افزایش|increase/i.test(sel.textContent)) return 1;
        const tl = tabs[0].closest('[role="tablist"]');
        if (!tl) return 1;
        const inp = [...document.querySelectorAll('input')].find(i =>
            !tl.contains(i) && (tl.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING));
        const p = inp ? parseFloat(clean(inp.value)) : 0;
        return p > 0 ? 1 + p / 100 : 1;
    }

    // ---------- قفل صفحه ----------
    let lockUntil = 0;
    function showLock() {
        if (Date.now() < lockUntil) return;
        lockUntil = Date.now() + LOCK_MS;
        const d = document.createElement('div');
        d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.88);' +
            'color:#fff;display:flex;align-items:center;justify-content:center;text-align:center;' +
            'font:bold 18px sans-serif;padding:24px;direction:rtl';
        d.textContent = 'سقف شرط ' + MAX_USDT + ' تتر رد شد. شرط‌بندی خودکار متوقف شد.';
        document.body.appendChild(d);
        setTimeout(() => d.remove(), LOCK_MS);
    }

    function trip() {
        stopAuto();
        showLock();
    }

    // ---------- Hard clamp + intercept native setter ----------
    function formatAmount(max) {
        return (Math.floor(max * 1e8) / 1e8).toFixed(8).replace(/\.?0+$/, '') || '0';
    }

    function forceClamp(el, max) {
        if (!el) return;
        const current = parseFloat(clean(el.value));
        if (current > max || isNaN(current)) {
            const safe = formatAmount(max);
            // Use native setter so React/Vue doesn’t fight us as much
            nativeSetter.call(el, safe);
            el.dispatchEvent(new Event('input',  { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }
    }

    // Override the value property on the specific input so the site cannot set higher values
    function protectInput(el) {
        if (!el || el.__capProtected) return;
        el.__capProtected = true;

        const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        Object.defineProperty(el, 'value', {
            get() {
                return desc.get.call(this);
            },
            set(v) {
                const box = getBox();
                const cur = box ? ((box.querySelector('img') || {}).alt || '').trim() : 'USDT';
                const max = capFor(cur);
                const num = parseFloat(clean(v));
                if (max > 0 && num > max) {
                    desc.set.call(this, formatAmount(max));
                    // also trip auto-bet if it was trying to go higher
                    if (autoRunning()) trip();
                } else {
                    desc.set.call(this, v);
                }
            },
            configurable: true
        });
    }

    // ---------- بررسی اصلی ----------
    function check() {
        const el = getInput();
        if (!el) return;

        protectInput(el); // make sure the input is protected

        const box = getBox();
        const cur = ((box.querySelector('img') || {}).alt || '').trim();
        const max = capFor(cur);
        if (max <= 0) return; // still loading price → do nothing

        const v = parseFloat(clean(el.value));
        const running = autoRunning();

        // Hard clamp
        if (v > max) {
            forceClamp(el, max);
            if (running) trip();
            return;
        }

        // Stop auto-bet one step before it would exceed
        if (STOP_AHEAD && running && v * lossGrowth() > max) {
            trip();
        }
    }

    // Block half / double / increase buttons when they would exceed the cap
    document.addEventListener('click', e => {
        const btn = e.target.closest('button');
        if (!btn) return;

        const track = btn.dataset.track || '';
        if (!/bet_amount_(half|double|max|plus|increase)/i.test(track) &&
            !/half|double|×2|2x|افزایش|دوبرابر/i.test(btn.textContent)) {
            return;
        }

        const el = getInput();
        if (!el) return;

        const box = getBox();
        const cur = ((box.querySelector('img') || {}).alt || '').trim();
        const max = capFor(cur);
        if (max <= 0) return;

        const current = parseFloat(clean(el.value)) || 0;
        let next = current;

        if (/half|½/i.test(track + btn.textContent)) next = current / 2;
        else if (/double|×2|2x|دوبرابر/i.test(track + btn.textContent)) next = current * 2;
        else if (/max|maximum/i.test(track + btn.textContent)) next = max + 1; // force block
        else next = current * 1.1; // generic increase

        if (next > max) {
            e.preventDefault();
            e.stopImmediatePropagation();
            forceClamp(el, max);
            if (autoRunning()) trip();
        }
    }, true);

    // Continuous monitoring
    setInterval(check, 40);
    document.addEventListener('input',  () => setTimeout(check, 0), true);
    document.addEventListener('change', () => setTimeout(check, 0), true);
    document.addEventListener('keyup',  () => setTimeout(check, 0), true);
    document.addEventListener('click',  () => { check(); setTimeout(check, 0); }, true);

    // Also watch for dynamically added inputs
    const observer = new MutationObserver(() => {
        const el = getInput();
        if (el) protectInput(el);
    });
    observer.observe(document.body, { childList: true, subtree: true });

})();
