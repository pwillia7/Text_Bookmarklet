// A one-time pointer to the appearance (palette) button for first-time users.
//
// It waits for a calm moment instead of greeting people on load: after they
// pause writing, or after they've looked around for a while without typing.
// It never shows while a popover or the help overlay is open, or while the
// button is hidden (focus mode, the closed mobile drawer). It goes away for
// good once the person opens Appearance by any route, dismisses it, or has
// seen it twice. People who already have saved notes never see it.

var KEY = 'notes:appearance-hint';
var MAX_SHOWINGS = 2;
var STAY_MS = 20000;            // hide on its own after this long
var EARLIEST_MS = 6000;         // never in the first seconds after load
var AFTER_TYPING_IDLE_MS = 2500;
var BROWSING_MS = 20000;        // or this long on the page without typing...
var BROWSING_IDLE_MS = 5000;    // ...and nothing typed for this long

function read() {
    try {
        var v = JSON.parse(localStorage.getItem(KEY) || 'null');
        return v && typeof v === 'object' ? v : null;
    } catch (e) {
        return null;
    }
}

function write(v) {
    try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* private mode: show once per visit */ }
}

var state = null;
var bubble = null;
var button = null;
var onOpen = null;
var timer = 0;
var hideTimer = 0;
var watch = 0;

function finish() {
    state = { done: true };
    write(state);
    clearTimeout(timer);
    hide();
}

// Call when Appearance opens, whoever opened it: the person has found it.
export function appearanceSeen() {
    if (state && !state.done) finish();
}

export function initAppearanceHint(opts) {
    button = opts.button;
    onOpen = opts.onOpen;
    state = read();
    if (!state) {
        // Only a brand-new install gets the hint.
        state = opts.firstRun ? { done: false, shown: 0 } : { done: true };
        write(state);
    }
    if (state.done) return;

    var loaded = performance.now();
    var typed = false;
    var lastInput = 0;
    function noteInput(e) {
        // Writing, not moving around (Tab to reach the hint must not hide it).
        if (e.type === 'keydown' && (e.ctrlKey || e.metaKey || e.altKey ||
            (e.key.length !== 1 && e.key !== 'Enter' && e.key !== 'Backspace'))) return;
        typed = true;
        lastInput = performance.now();
        // Out of the way as soon as they start writing again.
        if (bubble && !bubble.contains(e.target)) hide(true);
    }
    document.addEventListener('input', noteInput, true);
    document.addEventListener('keydown', noteInput, true);

    window.addEventListener('storage', function(e) {
        if (e.key !== KEY) return;
        var next = read();
        if (next && next.done) { state = next; clearTimeout(timer); hide(); }
    });

    function calm() {
        var now = performance.now();
        if (now - loaded < EARLIEST_MS) return false;
        var idle = now - (lastInput || loaded);
        if (typed) return idle >= AFTER_TYPING_IDLE_MS;
        return now - loaded >= BROWSING_MS && idle >= BROWSING_IDLE_MS;
    }

    function check() {
        timer = 0;
        if (state.done || bubble) return;
        if (document.hidden || !calm() || busy() || !visible()) {
            timer = setTimeout(check, 1500);
            return;
        }
        show();
    }
    timer = setTimeout(check, EARLIEST_MS);
}

function busy() {
    return !!document.querySelector('.popover, .help-overlay, .toast');
}

// On screen and not covered (the mobile drawer slides the list off-screen;
// focus mode hides it).
function visible() {
    var r = button.getBoundingClientRect();
    if (r.width === 0 || r.right <= 0 || r.left >= innerWidth || r.bottom <= 0 || r.top >= innerHeight) return false;
    var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && button.contains(hit);
}

function el(tag, className, text) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (text) n.textContent = text;
    return n;
}

function show() {
    state.shown = (state.shown || 0) + 1;
    if (state.shown >= MAX_SHOWINGS) state.done = true;
    write(state);

    bubble = el('div', 'appearance-hint');
    bubble.setAttribute('role', 'status');
    var text = el('p', 'appearance-hint-text');
    text.appendChild(el('strong', null, 'Make it yours. '));
    text.appendChild(document.createTextNode('Themes, backgrounds, materials and fonts are here.'));
    bubble.appendChild(text);
    var actions = el('div', 'appearance-hint-actions');
    var go = el('button', 'appearance-hint-go', 'Show me');
    go.type = 'button';
    go.onclick = function() {
        finish();
        onOpen();
    };
    var later = el('button', 'appearance-hint-dismiss', 'Got it');
    later.type = 'button';
    later.onclick = finish;
    actions.appendChild(later);
    actions.appendChild(go);
    bubble.appendChild(actions);
    bubble.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') { e.stopPropagation(); finish(); button.focus(); }
    });
    document.body.appendChild(bubble);
    button.classList.add('has-hint');
    place();
    window.addEventListener('resize', place);
    // The list can be hidden or the drawer closed without a resize.
    watch = setInterval(place, 1000);
    hideTimer = setTimeout(function() { hide(true); }, STAY_MS);
}

function place() {
    if (!bubble) return;
    if (!visible()) { hide(true); return; }
    var r = button.getBoundingClientRect();
    var w = bubble.offsetWidth;
    var h = bubble.offsetHeight;
    var gap = 12;
    var cx = r.left + r.width / 2;
    var left = Math.max(8, Math.min(innerWidth - w - 8, cx - w / 2));
    var top = r.top - h - gap;
    var below = top < 8;
    if (below) top = r.bottom + gap;
    bubble.style.left = left + 'px';
    bubble.style.top = top + 'px';
    bubble.style.setProperty('--arrow-x', (cx - left) + 'px');
    bubble.classList.toggle('is-below', below);
}

// soft: it went away by itself (typing, timeout, button hidden). It may come
// back on a later visit if it hasn't been shown twice yet.
function hide(soft) {
    clearTimeout(hideTimer);
    clearInterval(watch);
    window.removeEventListener('resize', place);
    if (button) button.classList.remove('has-hint');
    if (!bubble) return;
    var b = bubble;
    bubble = null;
    if (soft) {
        b.classList.add('is-leaving');
        setTimeout(function() { b.remove(); }, 200);
    } else {
        b.remove();
    }
}
