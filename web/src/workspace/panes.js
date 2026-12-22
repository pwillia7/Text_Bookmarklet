// Fluid split panes: resizable boundaries, a note that lifts off the list
// when dragged, a slot that opens where it will land, and panes that move
// like objects when they open, close and change places.
//
// All of it is real layout. The boundary between two panes is a focusable
// separator (pointer or arrow keys); the slot is a flex item that grows, so
// the panes beside it really make room; opening, closing and rearranging
// use FLIP: the DOM changes at once, then each pane springs from where it
// was to where it is. The GPU only reads the resulting boxes (tracker.js),
// so text, selection and hit testing are never out of step with what is
// drawn. In the classic look only the resizable boundary is active.
//
// DOM animation runs on its own animation frames and asks the stage to draw
// each frame while anything moves, so the CSS-only fallback moves too.

import { hint, clearHint } from './tracker.js';
import { spring, stepSpring, calm } from './dynamics.js';
import { PRESETS } from './materials.js';
import { requestRender } from './stage.js';

const MIN_PANE = 220;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const BLANK_IMAGE = new Image();
BLANK_IMAGE.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

let entryContent = null;
let raf = 0;
let lastTick = 0;
const animations = new Set();   // objects with step(dt) -> boolean (still moving)

// State the GPU reads: the glass surface tension at the boundary being held.
export const paneDynamics = {
    neck: { x: 0, y: 0, strength: 0, reach: 120 },
    // E-ink refresh: progress 0..1 (1 = idle) over a region [cx, cy, hx, hy].
    flash: { t: 1, rect: [0, 0, 0, 0] },
    busy: false,
    // Called by the workspace frame; the work itself happens in tick().
    step() {
        return paneDynamics.busy;
    }
};

function material() {
    return document.documentElement.getAttribute('data-material');
}

function preset() {
    return PRESETS[material()] || PRESETS.paper;
}

// E-ink doesn't move things: layout changes happen at once, with a refresh.
function still() {
    return material() === 'eink' || reducedMotion.matches;
}

function cfg(name) {
    const c = preset().springs[name];
    return reducedMotion.matches ? calm(c) : c;
}

function run(anim) {
    animations.add(anim);
    if (!raf) {
        lastTick = 0;
        raf = requestAnimationFrame(tick);
    }
}

function tick(now) {
    raf = 0;
    const dt = lastTick ? Math.min((now - lastTick) / 1000, 0.05) : 1 / 60;
    lastTick = now;
    for (const anim of Array.from(animations)) {
        let moving = false;
        try {
            moving = anim.step(dt);
        } catch (e) {
            console.error(e);
        }
        if (!moving) {
            animations.delete(anim);
            if (anim.done) anim.done();
        }
    }
    paneDynamics.busy = animations.size > 0;
    requestRender();
    if (animations.size) raf = requestAnimationFrame(tick);
}

// ------------------------------------------------------------ boundaries

function splitOf(node) {
    return node && node.closest ? node.closest('.split-horizontal') : null;
}

function panesIn(split) {
    return Array.from(split.children).filter((c) => c.classList.contains('entry-pane'));
}

// One separator between every two neighbouring panes, none elsewhere.
function normalizeDividers() {
    entryContent.querySelectorAll('.split-horizontal').forEach((split) => {
        const kids = Array.from(split.children);
        let prevPane = null;
        let pendingDivider = null;
        kids.forEach((kid) => {
            if (kid.classList.contains('pane-divider')) {
                if (!prevPane || pendingDivider) kid.remove();
                else pendingDivider = kid;
            } else if (kid.classList.contains('entry-pane')) {
                if (prevPane && !pendingDivider) split.insertBefore(createDivider(), kid);
                prevPane = kid;
                pendingDivider = null;
            }
        });
        if (pendingDivider) pendingDivider.remove();
        updateDividerValues(split);
    });
}

function createDivider() {
    const d = document.createElement('div');
    d.className = 'pane-divider';
    d.tabIndex = 0;
    d.setAttribute('role', 'separator');
    d.setAttribute('aria-orientation', 'vertical');
    d.setAttribute('aria-label', 'Resize panes');
    d.title = 'Drag to resize, double-click to make equal. Arrow keys work too.';
    d.addEventListener('pointerdown', onDividerDown);
    d.addEventListener('keydown', onDividerKey);
    d.addEventListener('dblclick', () => equalize(splitOf(d)));
    return d;
}

function neighbours(divider) {
    let a = divider.previousElementSibling;
    while (a && !a.classList.contains('entry-pane')) a = a.previousElementSibling;
    let b = divider.nextElementSibling;
    while (b && !b.classList.contains('entry-pane')) b = b.nextElementSibling;
    return [a, b];
}

// Pane widths are kept as flex-grow ratios so they survive window resizes.
function setWidths(a, b, wa, wb) {
    a.style.flex = wa.toFixed(2) + ' 1 0';
    b.style.flex = wb.toFixed(2) + ' 1 0';
}

function resizeBy(divider, dx) {
    const [a, b] = neighbours(divider);
    if (!a || !b) return 0;
    const wa = a.getBoundingClientRect().width;
    const wb = b.getBoundingClientRect().width;
    const total = wa + wb;
    const min = Math.min(MIN_PANE, total / 2 - 1);
    const na = Math.min(Math.max(wa + dx, min), total - min);
    // Keep the other panes' grow values in proportion to their real widths.
    panesIn(splitOf(divider)).forEach((p) => {
        if (p !== a && p !== b) p.style.flex = p.getBoundingClientRect().width.toFixed(2) + ' 1 0';
    });
    setWidths(a, b, na, total - na);
    updateDividerValues(splitOf(divider));
    return na - wa;
}

function equalize(split) {
    if (!split) return;
    const list = panesIn(split);
    const rects = list.map((p) => p.getBoundingClientRect());
    animateLayout(list, rects, () => list.forEach((p) => { p.style.flex = '1 1 0'; }));
    updateDividerValues(split);
}

function updateDividerValues(split) {
    if (!split) return;
    split.querySelectorAll(':scope > .pane-divider').forEach((d) => {
        const [a, b] = neighbours(d);
        if (!a || !b) return;
        const wa = a.getBoundingClientRect().width;
        const wb = b.getBoundingClientRect().width;
        const pct = wa + wb > 0 ? Math.round((wa / (wa + wb)) * 100) : 50;
        d.setAttribute('aria-valuenow', String(pct));
        d.setAttribute('aria-valuemin', '0');
        d.setAttribute('aria-valuemax', '100');
        d.setAttribute('aria-valuetext', 'Left pane ' + pct + '%');
    });
}

function onDividerKey(e) {
    const step = e.shiftKey ? 96 : 24;
    let dx = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'Home') dx = -1e5;
    else if (e.key === 'End') dx = 1e5;
    else if (e.key === 'Enter') {
        e.preventDefault();
        equalize(splitOf(e.currentTarget));
        return;
    } else return;
    e.preventDefault();
    resizeBy(e.currentTarget, dx);
    requestRender();
}

// The boundary under the pointer. Precise: the panes follow the pointer
// exactly; only the drawn edges respond with material-specific motion.
function onDividerDown(e) {
    if (e.button !== 0) return;
    const divider = e.currentTarget;
    e.preventDefault();
    divider.setPointerCapture(e.pointerId);
    divider.classList.add('is-dragging');
    document.body.classList.add('resizing-panes');
    const [a, b] = neighbours(divider);
    let lastX = e.clientX;
    let pointerY = e.clientY;
    let velocity = 0;
    let target = 0;
    let lastMove = performance.now();
    const bow = spring(0);
    const drag = spring(0);
    let held = true;

    const move = (ev) => {
        const now = performance.now();
        const moved = resizeBy(divider, ev.clientX - lastX);
        const dtm = Math.max((now - lastMove) / 1000, 1 / 240);
        velocity = velocity * 0.6 + (moved / dtm) * 0.4;
        lastMove = now;
        lastX += moved;
        pointerY = ev.clientY;
        requestRender();
    };
    const up = () => {
        held = false;
        divider.classList.remove('is-dragging');
        document.body.classList.remove('resizing-panes');
        divider.removeEventListener('pointermove', move);
        divider.removeEventListener('pointerup', up);
        divider.removeEventListener('pointercancel', up);
    };
    divider.addEventListener('pointermove', move);
    divider.addEventListener('pointerup', up);
    divider.addEventListener('pointercancel', up);

    run({
        step(dt) {
            // Velocity decays when the pointer rests.
            if (performance.now() - lastMove > 60) velocity *= Math.exp(-dt * 12);
            const mat = material();
            const flexible = mat === 'paper';
            target = flexible ? Math.max(-7, Math.min(7, velocity * 0.012)) : 0;
            let moving = stepSpring(bow, target, dt, cfg('lift'));
            moving = stepSpring(drag, held ? 1 : 0, dt, cfg('hover')) || moving;
            const box = divider.getBoundingClientRect();
            const grip = Math.max(-box.height / 2 + 30, Math.min(box.height / 2 - 30, pointerY - (box.top + box.height / 2)));
            // Paper: the edges either side bow with the motion, like sheets being pushed.
            if (a) hint(a, { bowR: bow.value });
            if (b) hint(b, { bowL: -bow.value });
            hint(divider, { drag: drag.value, grip: held ? grip : 0 });
            // Glass: the panes reach for each other where the boundary is held.
            if (mat === 'glass') {
                paneDynamics.neck = {
                    x: box.left + box.width / 2,
                    y: pointerY,
                    strength: drag.value * (14 + Math.min(10, Math.abs(velocity) * 0.01)),
                    reach: 130
                };
            }
            return held || moving || Math.abs(velocity) > 1;
        },
        done() {
            if (a) hint(a, { bowR: 0 });
            if (b) hint(b, { bowL: 0 });
            hint(divider, { drag: 0, grip: 0 });
            paneDynamics.neck = { x: 0, y: 0, strength: 0, reach: 120 };
            updateDividerValues(splitOf(divider));
        }
    });
}

// ------------------------------------------------------------ FLIP

function rectsOf(list) {
    return list.map((el) => el.getBoundingClientRect());
}

// Springs each element from its old box to its new one. `mutate` changes
// the DOM; elements that are new after it can be given a `from` box.
function animateLayout(list, before, mutate, opts) {
    if (!material() || still()) {
        mutate();
        return;
    }
    mutate();
    const options = opts || {};
    list.forEach((el, i) => {
        if (!el.isConnected) return;
        const from = (options.from && options.from.get(el)) || before[i];
        if (!from) return;
        flip(el, from, options.lift && options.lift.get(el));
    });
}

function flip(el, from, liftAmount) {
    const to = el.getBoundingClientRect();
    if (!to.width || !to.height) return;
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    const sx = Math.max(0.35, from.width / to.width);
    const sy = Math.max(0.2, from.height / to.height);
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.005 && Math.abs(sy - 1) < 0.005) return;
    const state = { x: spring(dx), y: spring(dy), sx: spring(sx), sy: spring(sy) };
    const lift = spring(liftAmount || Math.min(1, Math.hypot(dx, dy) / 600 + Math.abs(1 - sx) * 0.8));
    el.style.transformOrigin = '0 0';
    if (el._flip) animations.delete(el._flip);
    const anim = {
        step(dt) {
            const c = cfg('rect');
            let m = stepSpring(state.x, 0, dt, c);
            m = stepSpring(state.y, 0, dt, c) || m;
            m = stepSpring(state.sx, 1, dt, c) || m;
            m = stepSpring(state.sy, 1, dt, c) || m;
            m = stepSpring(lift, 0, dt, cfg('lift')) || m;
            el.style.transform = 'translate(' + state.x.value.toFixed(2) + 'px,' + state.y.value.toFixed(2) + 'px) scale(' +
                state.sx.value.toFixed(4) + ',' + state.sy.value.toFixed(4) + ')';
            hint(el, { lift: lift.value, animating: m });
            return m;
        },
        done() {
            el.style.transform = '';
            el.style.transformOrigin = '';
            hint(el, { lift: 0, animating: false });
            el._flip = null;
        }
    };
    el._flip = anim;
    anim.step(0);
    run(anim);
}

function allPanes() {
    return Array.from(entryContent.querySelectorAll('.entry-pane'));
}

// Rearranging: every pane slides to its new place.
export function animateReorder(mutate) {
    const list = allPanes();
    animateLayout(list, rectsOf(list), mutate);
}

// Closing: the pane lifts away and fades while its neighbours close the gap.
export function animateClose(pane, done) {
    const others = allPanes().filter((p) => p !== pane);
    const before = rectsOf(others);
    if (material() && !still()) {
        const box = pane.getBoundingClientRect();
        const ghost = pane.cloneNode(true);
        ghost.classList.add('pane-departing');
        ghost.classList.remove('is-active-pane');
        ghost.removeAttribute('data-entry-id');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.inert = true;
        Object.assign(ghost.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' });
        document.body.appendChild(ghost);
        const lift = spring(0);
        const fade = spring(1);
        run({
            step(dt) {
                let m = stepSpring(lift, 1, dt, cfg('lift'));
                m = stepSpring(fade, 0, dt, { stiffness: 90, damping: 19 }) || m;
                const k = Math.max(0, fade.value);
                ghost.style.opacity = String(k);
                ghost.style.transform = 'translateY(' + (-10 * lift.value).toFixed(2) + 'px) scale(' + (1 - 0.03 * lift.value).toFixed(4) + ')';
                hint(ghost, { lift: lift.value * 0.6, fade: k, animating: true });
                return m && k > 0.02;
            },
            done() {
                clearHint(ghost);
                ghost.remove();
                requestRender();
            }
        });
    }
    animateLayout(others, before, done);
}

// ------------------------------------------------------------ dragging a note

let drag = null;     // { kind: 'entry'|'pane', ghost, source, x, y, ... }
let slot = null;     // { el, open, index, closing }

function makeGhost(sourceEl, kind) {
    const g = document.createElement('div');
    g.className = 'drag-ghost';
    g.setAttribute('aria-hidden', 'true');
    const title = document.createElement('span');
    title.className = 'drag-ghost-title';
    const preview = document.createElement('span');
    preview.className = 'drag-ghost-preview';
    if (kind === 'entry') {
        title.textContent = (sourceEl.querySelector('.entry-item-title') || {}).textContent || '';
        preview.textContent = (sourceEl.querySelector('.entry-item-preview') || {}).textContent || '';
    } else {
        const pane = sourceEl.closest('.entry-pane');
        title.textContent = (pane.querySelector('.pane-title-text') || {}).textContent || '';
        const body = pane.querySelector('.content-editable, .schedule-status');
        preview.textContent = body ? body.textContent.slice(0, 140) : '';
    }
    g.appendChild(title);
    g.appendChild(preview);
    document.body.appendChild(g);
    return g;
}

function onDragStart(e) {
    if (!material()) return;
    const row = e.target.closest && e.target.closest('.entry-item');
    const bar = !row && e.target.closest && e.target.closest('.pane-title');
    if (!row && !bar) return;
    const kind = row ? 'entry' : 'pane';
    const source = row || bar;
    const box = source.getBoundingClientRect();
    try {
        e.dataTransfer.setDragImage(BLANK_IMAGE, 0, 0);
    } catch (err) {
        return; // keep the browser's own drag image
    }
    const ghost = makeGhost(source, kind);
    const gw = ghost.offsetWidth;
    // Hold the ghost where it was grabbed, scaled to its size.
    const grabX = Math.min(Math.max((e.clientX - box.left) / Math.max(box.width, 1), 0.1), 0.9) * gw;
    const grabY = Math.min(e.clientY - box.top, 28);
    drag = {
        kind, source, ghost, grabX, grabY,
        px: e.clientX, py: e.clientY,
        x: spring(box.left), y: spring(box.top), tilt: spring(0), lift: spring(0), alpha: spring(1),
        from: box, dropped: false, ended: false, vx: 0, lastPx: e.clientX
    };
    source.classList.add('is-lifted');
    const d = drag;
    run({
        step(dt) {
            const reduced = reducedMotion.matches;
            const c = cfg('rect');
            const tx = d.ended && !d.dropped ? d.from.left : d.px - d.grabX;
            const ty = d.ended && !d.dropped ? d.from.top : d.py - d.grabY;
            let m = stepSpring(d.x, tx, dt, reduced ? calm(c) : { stiffness: c.stiffness * 2.2, damping: c.damping * 1.5 });
            m = stepSpring(d.y, ty, dt, reduced ? calm(c) : { stiffness: c.stiffness * 2.2, damping: c.damping * 1.5 }) || m;
            const vx = (d.px - d.lastPx) / Math.max(dt, 1e-3);
            d.lastPx = d.px;
            d.vx = d.vx * 0.8 + vx * 0.2;
            const tilt = reduced || d.ended || material() === 'eink' ? 0 : Math.max(-4, Math.min(4, d.vx * 0.006));
            m = stepSpring(d.tilt, tilt, dt, cfg('lift')) || m;
            m = stepSpring(d.lift, d.ended ? 0 : 1, dt, cfg('lift')) || m;
            m = stepSpring(d.alpha, d.ended ? 0 : 1, dt, { stiffness: 160, damping: 26 }) || m;
            d.ghost.style.transform = 'translate(' + d.x.value.toFixed(1) + 'px,' + d.y.value.toFixed(1) + 'px) rotate(' +
                d.tilt.value.toFixed(2) + 'deg) scale(' + (1 + 0.025 * d.lift.value).toFixed(4) + ')';
            d.ghost.style.opacity = String(Math.max(0, Math.min(1, d.alpha.value)));
            hint(d.ghost, { lift: d.lift.value, animating: true });
            updateProximity(d);
            return !d.ended || (m && d.alpha.value > 0.02);
        },
        done() {
            clearHint(d.ghost);
            d.ghost.remove();
            d.source.classList.remove('is-lifted');
            if (drag === d) drag = null;
            requestRender();
        }
    });
}

function onDragOver(e) {
    if (!drag) return;
    drag.px = e.clientX;
    drag.py = e.clientY;
    if (drag.kind === 'entry') placeSlot(e.clientX, e.clientY);
}

function onDragEnd() {
    if (!drag) return;
    drag.ended = true;
    closeSlot();
    allPanes().forEach((p) => hint(p, { lift: 0 }));
}

// Nearby panes respond as the note comes close: the one it is heading for
// rises a little to meet it.
function updateProximity(d) {
    if (d.ended || d.kind !== 'entry') return;
    const list = allPanes();
    let best = null, bestDist = Infinity;
    list.forEach((p) => {
        const r = p.getBoundingClientRect();
        const dx = Math.max(r.left - d.px, 0, d.px - r.right);
        const dy = Math.max(r.top - d.py, 0, d.py - r.bottom);
        const dist = Math.hypot(dx, dy);
        if (dist < bestDist) { bestDist = dist; best = p; }
    });
    list.forEach((p) => {
        const near = p === best ? Math.max(0, 1 - bestDist / 260) : 0;
        hint(p, { lift: 0.14 * near });
    });
}

// Where a note dropped at x would go: before the pane whose middle is right of x.
function insertionIndex(x) {
    const list = allPanes();
    for (let i = 0; i < list.length; i++) {
        const r = list[i].getBoundingClientRect();
        if (x < r.left + r.width / 2) return i;
    }
    return list.length;
}

function editorBox() {
    return entryContent.getBoundingClientRect();
}

function placeSlot(x, y) {
    const box = editorBox();
    const inside = x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    const list = allPanes();
    if (!inside || !list.length || window.matchMedia('(max-width: 720px)').matches) {
        closeSlot();
        return;
    }
    const index = insertionIndex(x);
    if (slot && !slot.closing && slot.index === index) return;
    if (slot && slot.closing) {
        animations.delete(slot.anim);
        slot.el.remove();
        slot = null;
    }
    const parent = list[0].parentElement;
    const el = slot ? slot.el : document.createElement('div');
    el.className = 'pane-slot';
    el.setAttribute('aria-hidden', 'true');
    const ref = index < list.length ? list[index] : null;
    // Keep separators between panes; the slot goes just before its pane, or last.
    let before = ref;
    if (ref && ref.previousElementSibling && ref.previousElementSibling.classList.contains('pane-divider')) before = ref.previousElementSibling;
    const panesBefore = allPanes();
    const rects = rectsOf(panesBefore);
    parent.insertBefore(el, before);
    if (!slot) {
        slot = { el, open: spring(0), index, closing: false };
        const s = slot;
        s.anim = {
            step(dt) {
                const m = stepSpring(s.open, s.closing ? 0 : 1, dt, cfg('rect'));
                const v = Math.max(0, s.open.value);
                s.el.style.flex = v.toFixed(4) + ' 1 0';
                s.el.style.marginLeft = s.el.style.marginRight = 'calc(var(--mat-gap, 10px) * ' + (v * 0.5).toFixed(3) + ')';
                hint(s.el, { open: Math.min(1, v) });
                return s.closing ? m || v > 0.01 : true;
            },
            done() {
                s.el.remove();
                clearHint(s.el);
                if (slot === s) slot = null;
            }
        };
        run(s.anim);
    } else {
        slot.index = index;
        // Moving the slot slides the panes it passes.
        panesBefore.forEach((p, i) => flip(p, rects[i], 0.05));
    }
}

function closeSlot() {
    if (slot && !slot.closing) slot.closing = true;
}

// For the drop handler: where the note goes, and the slot is removed at once.
export function takeDropIndex() {
    if (!slot || slot.closing) return -1;
    const index = slot.index;
    animations.delete(slot.anim);
    clearHint(slot.el);
    slot.el.remove();
    slot = null;
    return index;
}

// After a dropped note's pane is in the DOM: it settles from where the
// ghost was into its place, and the panes it displaced slide over.
export function settleNewPane(pane, displaced, displacedRects) {
    if (!pane || still()) {
        if (drag) {
            drag.dropped = true;
            drag.ended = true;
            drag.alpha.value = 0;
            drag.ghost.style.opacity = '0';
        }
        return;
    }
    if (displaced) displaced.forEach((p, i) => { if (p !== pane) flip(p, displacedRects[i], 0.05); });
    if (!drag || !material() || reducedMotion.matches) return;
    const g = drag.ghost.getBoundingClientRect();
    drag.dropped = true;
    drag.ended = true;
    drag.alpha.value = 0;
    drag.ghost.style.opacity = '0';
    flip(pane, g, 1);
    // The text arrives a moment after the sheet lands.
    const kids = Array.from(pane.children);
    kids.forEach((k) => { k.style.opacity = '0'; });
    const appear = spring(0);
    let wait = 0.16;
    run({
        step(dt) {
            wait -= dt;
            if (wait > 0) return true;
            const m = stepSpring(appear, 1, dt, { stiffness: 120, damping: 22 });
            kids.forEach((k) => { k.style.opacity = String(Math.min(1, appear.value)); });
            return m;
        },
        done() {
            kids.forEach((k) => { k.style.opacity = ''; });
        }
    });
}

export function snapshotPanes() {
    const list = allPanes();
    return { list, rects: rectsOf(list) };
}

export function initPanes(opts) {
    entryContent = opts.entryContent;
    new MutationObserver(normalizeDividers).observe(entryContent, { childList: true, subtree: true });
    normalizeDividers();
    window.addEventListener('resize', () => entryContent.querySelectorAll('.split-horizontal').forEach(updateDividerValues));
    document.addEventListener('dragstart', onDragStart, true);
    document.addEventListener('dragover', onDragOver, true);
    document.addEventListener('dragend', onDragEnd, true);
    document.addEventListener('drop', () => {
        if (drag) drag.dropped = drag.dropped || false;
    }, true);
}
