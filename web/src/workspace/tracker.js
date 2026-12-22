// DOM -> GPU: finds the parts of the interface the workspace paints, keeps
// their boxes and animated state, and packs them into the records
// geometry.wgsl reads.
//
// The DOM stays in charge of layout, text, focus and input. Only surfaces
// that never scroll are painted on the GPU (the notes list as a whole, the
// panes, their toolbars and buttons, the boundaries between panes), so
// nothing painted here can lag behind the compositor while content scrolls.
// Rows inside the scrolling list and schedule are styled in CSS.
//
// Boxes are read with getBoundingClientRect once per rendered frame, which
// only happens on demand, and that includes any transform a pane is
// animating with, so a sheet flying into place is drawn where it is.

import { stepSpring, spring, calm, cssColorToLinear } from './dynamics.js';

export const MAX_SURFACES = 96;
export const SURFACE_FLOATS = 20;

export const KIND = { slab: 0, sheet: 1, strip: 2, key: 3, divider: 4, slot: 5, ghost: 6 };

const KEY_SELECTOR = [
    '#sidebar .sidebar-header > .icon-btn',
    '#sidebar .new-row > button',
    '#sidebar .sidebar-footer > button',
    '#entry-content .pane-title-actions > .icon-btn',
    '#entry-content .pane-title > .reveal-btn',
    '#entry-content .empty-state button'
].join(',');

const SOURCES = [
    ['slab', '#sidebar'],
    ['sheet', '#entry-content .entry-pane, .pane-departing'],
    ['strip', '#entry-content .entry-pane .pane-title, #sidebar .sidebar-footer'],
    ['divider', '#entry-content .pane-divider'],
    ['slot', '#entry-content .pane-slot'],
    ['key', KEY_SELECTOR],
    ['ghost', '.drag-ghost']
];

// Motion that other modules (pane dragging, closing) ask a surface to show:
// { lift: 0..1, bowL, bowR (px), fade: 0..1, grip (px), drag: 0..1, open: 0..1 }
const hints = new WeakMap();

export function hint(el, partial) {
    if (!el) return;
    hints.set(el, Object.assign(hints.get(el) || {}, partial));
}

export function clearHint(el) {
    hints.delete(el);
}

function isPrimaryKey(el) {
    return el.classList.contains('new-note-btn') || el.classList.contains('solid-btn');
}

export function createTracker(onChange) {
    const data = new Float32Array(MAX_SURFACES * SURFACE_FLOATS);
    const motion = new WeakMap();
    let found = [];
    let stale = true;
    let hovered = null;
    let pressed = null;
    const tintCache = new WeakMap();

    const touch = () => {
        stale = true;
        onChange();
    };

    // Typing changes the editor's DOM constantly; none of that moves a
    // surface, so mutations inside text areas are ignored.
    const quiet = (node) => {
        const el = node && (node.nodeType === 1 ? node : node.parentElement);
        return !!(el && el.closest && el.closest('.content-editable, .entry-list, .schedule-body, .popover, .toast-host'));
    };
    const mutations = new MutationObserver((records) => {
        for (const r of records) {
            if (!quiet(r.target)) {
                touch();
                return;
            }
        }
    });
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    const resize = new ResizeObserver(() => onChange());
    resize.observe(document.documentElement);
    window.addEventListener('resize', onChange);

    const keyOf = (target) => {
        const el = target && target.closest ? target.closest(KEY_SELECTOR + ', .pane-divider') : null;
        return el;
    };
    document.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'touch') return;
        const el = keyOf(e.target);
        if (el !== hovered) {
            hovered = el;
            onChange();
        }
    }, true);
    document.addEventListener('pointerleave', () => {
        hovered = null;
        onChange();
    });
    document.addEventListener('pointerdown', (e) => {
        pressed = keyOf(e.target);
        if (pressed) onChange();
    }, true);
    const release = () => {
        if (pressed) {
            pressed = null;
            onChange();
        }
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    document.addEventListener('keydown', (e) => {
        if (e.repeat || (e.key !== ' ' && e.key !== 'Enter')) return;
        const el = keyOf(e.target);
        if (el && el === document.activeElement) {
            pressed = el;
            onChange();
        }
    }, true);
    document.addEventListener('keyup', release, true);
    document.addEventListener('focusin', onChange);
    document.addEventListener('focusout', onChange);

    function discover() {
        found = [];
        for (const [kind, selector] of SOURCES) {
            document.querySelectorAll(selector).forEach((el) => {
                found.push({ el, kind, parent: kind === 'key' ? (el.closest('.entry-pane') || el.closest('#sidebar')) : null });
            });
        }
        stale = false;
    }

    function tintOf(el) {
        const bg = el.style.backgroundColor;
        if (!bg) return null;
        let cached = tintCache.get(el);
        if (!cached || cached.bg !== bg) {
            cached = { bg, rgb: cssColorToLinear(bg) };
            tintCache.set(el, cached);
        }
        return cached.rgb;
    }

    // ctx: { preset, activePane, reduced, viewport: [w, h] }
    // Returns { count, moving } after advancing every spring by dt.
    function step(dt, ctx) {
        if (stale) discover();
        const { preset, activePane, reduced } = ctx;
        const springs = preset.springs;
        const cfg = (c) => (reduced ? calm(c) : c);
        const [vw, vh] = ctx.viewport;
        const elevations = new Map();
        const sheets = [];
        const rest = [];
        let moving = false;

        for (const item of found) {
            const { el, kind } = item;
            if (!el.isConnected) continue;
            if (kind === 'strip' && !preset.strips) continue;
            const box = el.getBoundingClientRect();
            if (!(box.width > 0 && box.height > 0)) continue;
            if (box.right < -40 || box.left > vw + 40 || box.bottom < -40 || box.top > vh + 40) continue;
            if (kind === 'key' && getComputedStyle(el).visibility === 'hidden') continue;
            const h = hints.get(el) || {};
            let m = motion.get(el);
            if (!m) {
                m = { hover: spring(), press: spring(), lift: spring(h.lift || 0), active: spring(el === activePane ? 1 : 0), open: spring(0) };
                motion.set(el, m);
            }
            const focusRing = kind === 'key' && el === document.activeElement && el.matches(':focus-visible');
            moving = stepSpring(m.hover, el === hovered || focusRing ? 1 : 0, dt, cfg(springs.hover)) || moving;
            moving = stepSpring(m.press, el === pressed ? 1 : 0, dt, cfg(springs.press)) || moving;
            moving = stepSpring(m.lift, h.lift || 0, dt, cfg(springs.lift)) || moving;
            moving = stepSpring(m.active, el === activePane ? 1 : 0, dt, cfg(springs.hover)) || moving;
            moving = stepSpring(m.open, h.open || 0, dt, cfg(springs.rect)) || moving;
            if (h.animating) moving = true;
            const rec = { item, box, m, h };
            if (kind === 'sheet') sheets.push(rec);
            else rest.push(rec);
        }

        // Sheets in motion are packed last so they draw over the rest.
        sheets.sort((a, b) => (a.m.lift.value + (a.h.animating ? 1 : 0)) - (b.m.lift.value + (b.h.animating ? 1 : 0)));
        const ordered = rest.filter((r) => r.item.kind === 'slab')
            .concat(sheets)
            .concat(rest.filter((r) => r.item.kind !== 'slab'));

        let count = 0;
        for (const rec of ordered) {
            if (count >= MAX_SURFACES) break;
            const { item, m, h } = rec;
            const { el, kind } = item;
            let { left, top, right, bottom } = rec.box;
            const at = count * SURFACE_FLOATS;
            let radius = 0;
            let elevation = 0;
            let bevel = 1;
            const extra = [0, 0, 0, 0];
            let tint = null;

            if (kind === 'slab') {
                const drawer = getComputedStyle(el).position === 'fixed';
                // Run the slab off the screen edges it touches, so only its free edge shows.
                if (left <= 1) left -= 60;
                if (top <= 1) top -= 60;
                if (bottom >= vh - 1) bottom += 60;
                radius = preset.slab.radius;
                elevation = drawer ? preset.drawerElevation : preset.slab.elevation;
                bevel = preset.slab.bevel;
                elevations.set(el, elevation);
            } else if (kind === 'sheet') {
                const s = preset.sheet;
                const lifted = preset.ghost * 0.75;
                const base = s.elevation + s.active * m.active.value;
                elevation = base + (lifted - base) * Math.min(1, Math.max(0, m.lift.value));
                radius = s.radius;
                bevel = s.bevel;
                extra[0] = s.curl > 0 ? s.curl + 5 * m.lift.value : 0;
                extra[1] = h.bowL || 0;
                extra[2] = h.bowR || 0;
                extra[3] = h.fade === undefined ? 1 : h.fade;
                tint = tintOf(el);
                elevations.set(el, elevation);
            } else if (kind === 'strip') {
                elevation = el.closest('#sidebar') ? -1 : 1;
                if (el.closest('#sidebar')) {
                    if (left <= 1) left -= 60;
                    if (bottom >= vh - 1) bottom += 60;
                }
            } else if (kind === 'key') {
                radius = preset.key.radius;
                bevel = preset.key.bevel;
                elevation = preset.key.elevation(m.hover.value, m.press.value);
                extra[0] = isPrimaryKey(el) ? 1 : 0;
                const parent = item.parent;
                extra[3] = parent && elevations.has(parent) ? Math.max(elevations.get(parent), 0) : 0;
            } else if (kind === 'divider') {
                extra[0] = h.grip || 0;
                extra[1] = Math.max(h.drag || 0, 0);
            } else if (kind === 'slot') {
                radius = preset.sheet.radius;
                extra[0] = m.open.value;
            } else if (kind === 'ghost') {
                radius = preset.sheet.radius;
                elevation = preset.ghost * Math.max(0.2, m.lift.value);
                extra[3] = 1;
            }

            data[at] = (left + right) / 2;
            data[at + 1] = (top + bottom) / 2;
            data[at + 2] = (right - left) / 2;
            data[at + 3] = (bottom - top) / 2;
            data[at + 4] = KIND[kind];
            data[at + 5] = radius;
            data[at + 6] = elevation;
            data[at + 7] = bevel;
            data[at + 8] = m.hover.value;
            data[at + 9] = m.press.value;
            data[at + 10] = m.lift.value;
            data[at + 11] = m.active.value;
            data[at + 12] = extra[0];
            data[at + 13] = extra[1];
            data[at + 14] = extra[2];
            data[at + 15] = extra[3];
            data[at + 16] = tint ? tint[0] : 0;
            data[at + 17] = tint ? tint[1] : 0;
            data[at + 18] = tint ? tint[2] : 0;
            data[at + 19] = tint ? 1 : 0;
            count++;
        }
        return { count, moving, data };
    }

    return { step, invalidate: touch };
}
