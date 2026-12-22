// The material workspace: settings, the CSS mode classes, and the frame
// the shared stage draws when a material is on.
//
// One lamp lights the whole interface. It hangs above and to the left of
// the active pane and glides to whichever pane you move to. Focus mode (the
// notes list hidden) gathers its light into a pool on the active pane and
// lets the rest of the room fall dim; optionally the pool follows the
// paragraph you are writing, moving only when you change lines by a fair
// distance, and slowly.
//
// html[data-material] selects the material's CSS (layout, palette and a
// CSS-only rendering of the material). html.gpu-material is added once the
// GPU has drawn a frame: from then on the painted surfaces are transparent
// in the DOM and the canvas behind shows through. Without WebGPU, or with
// ?gpu=0, the CSS rendering is what you see.

import { MATERIALS, LIGHTS, PRESETS, materialById } from './materials.js';
import { createTracker } from './tracker.js';
import { createRenderer } from './renderer.js';
import { setMaterialProvider, requestRender } from './stage.js';
import { gpuSupported, onGpuFail } from '../gpu/context.js';
import { backdropFrame, backdropStyle, getBackdrop, FPS as BACKDROP_FPS } from '../backdrop/index.js';
import { approach, blackBody, cssColorToLinear, luminance, spring, stepSpring, calm } from './dynamics.js';
import { paneDynamics } from './panes.js';

export { MATERIALS, LIGHTS };

export const DEFAULTS = Object.freeze({
    id: 'paper',      // 'off' keeps the classic look
    light: 'lamp',    // 'lamp' (warm) or 'studio' (cool)
    follow: false     // in focus mode, the light follows the paragraph being written
});

const urlMaterial = new URLSearchParams(location.search).get('material');
// With ?capture=1 (headless testing) the packed surface records are exposed for inspection.
const debugRecords = new URLSearchParams(location.search).get('capture') === '1';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

let settings = { ...DEFAULTS };
let tracker = null;
let renderer = null;
let palette = null;
let gpuDrawn = false;
let dirty = true;
let lastDraw = 0;
let activePane = null;
let caret = null;          // { y, at } of the line being written, CSS px
let caretTimer = 0;

const lamp = { x: 0, y: 0, z: 1100, placed: false };
const pool = { x: 0, y: 0, rx: 400, ry: 400 };
const focusSpring = spring(0);

function preset() {
    return PRESETS[settings.id] || PRESETS.paper;
}

export function materialActive() {
    return settings.id !== 'off';
}

function onChange() {
    dirty = true;
    requestRender();
}

// ------------------------------------------------------------ CSS

function applyCss() {
    const root = document.documentElement;
    if (settings.id === 'off') {
        root.removeAttribute('data-material');
    } else {
        root.setAttribute('data-material', settings.id);
    }
    root.setAttribute('data-light', settings.light);
    const gpuOn = settings.id !== 'off' && gpuSupported() && gpuDrawn;
    root.classList.toggle('gpu-material', gpuOn);
    palette = null;
    window.dispatchEvent(new Event('materialchange'));
}

function readPalette() {
    const cs = getComputedStyle(document.documentElement);
    const v = (name, fallback) => cssColorToLinear(cs.getPropertyValue(name)) || fallback;
    const paper = v('--paper', [0.9, 0.9, 0.9]);
    const shelf = v('--shelf', [0.85, 0.85, 0.85]);
    const desk = v('--desk', shelf.map((c) => c * 0.8));
    const ink = v('--ink', [0.02, 0.02, 0.02]);
    let accent = v('--mat-accent', null) || v('--accent', [0.1, 0.1, 0.1]);
    const dark = luminance(paper) < 0.18;
    return { paper, shelf, desk, ink, accent, dark };
}

// ------------------------------------------------------------ the active pane

function panes() {
    return Array.from(document.querySelectorAll('#entry-content .entry-pane'));
}

function setActivePane(pane) {
    if (pane === activePane) return;
    if (activePane) activePane.classList.remove('is-active-pane');
    activePane = pane;
    if (pane) pane.classList.add('is-active-pane');
    onChange();
}

function ensureActivePane() {
    if (activePane && activePane.isConnected && activePane.closest('#entry-content')) return activePane;
    const list = panes();
    setActivePane(list[0] || null);
    return activePane;
}

function onFocusIn(e) {
    const pane = e.target && e.target.closest && e.target.closest('#entry-content .entry-pane');
    if (pane) setActivePane(pane);
}

// The line being written, for the light that follows it.
function trackCaret() {
    if (!settings.follow) return;
    clearTimeout(caretTimer);
    // Wait until typing pauses so the light never moves mid-word.
    caretTimer = setTimeout(() => {
        const sel = document.getSelection();
        if (!sel || !sel.rangeCount) return;
        const node = sel.focusNode;
        const el = node && (node.nodeType === 1 ? node : node.parentElement);
        const editor = el && el.closest && el.closest('.content-editable');
        if (!editor) return;
        const range = sel.getRangeAt(0).cloneRange();
        range.collapse(false);
        let rect = range.getBoundingClientRect();
        if (!rect || (!rect.height && !rect.top)) {
            const line = el.closest('.content-editable > *') || el;
            rect = line.getBoundingClientRect();
        }
        const y = rect.top + rect.height / 2;
        // Only move for a real change of place: about three lines.
        if (!caret || Math.abs(caret.y - y) > 72) {
            caret = { y };
            onChange();
        }
    }, 450);
}

// ------------------------------------------------------------ lighting

function lightTargets(viewport, focus) {
    const p = preset();
    const pane = ensureActivePane();
    const box = pane ? pane.getBoundingClientRect() : document.getElementById('entry-content').getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    let target = {
        x: box.left + box.width * 0.3,
        y: box.top - 150,
        z: p.lampHeight * (focus ? 0.82 : 1),
        px: cx, py: cy,
        rx: box.width / 2 + 24, ry: box.height / 2 + 24
    };
    if (focus && settings.follow && caret && pane && pane.querySelector('.content-editable')) {
        const y = Math.min(Math.max(caret.y, box.top + 80), box.bottom - 80);
        target.y = y - 300;
        target.py = y + 40;
        target.ry = Math.min(box.height / 2 + 24, 250);
        target.z = p.lampHeight * 0.7;
    }
    return target;
}

function stepLight(dt, viewport, reduced) {
    const focus = document.body.classList.contains('sidebar-collapsed') && !document.body.classList.contains('drawer-open');
    const multi = panes().length > 1;
    const t = lightTargets(viewport, focus);
    const tau = reduced ? 0.04 : 0.55;
    if (!lamp.placed) {
        Object.assign(lamp, { x: t.x, y: t.y, z: t.z, placed: true });
        Object.assign(pool, { x: t.px, y: t.py, rx: t.rx, ry: t.ry });
    }
    const before = lamp.x + lamp.y + lamp.z + pool.x + pool.y + pool.rx + pool.ry;
    lamp.x = approach(lamp.x, t.x, dt, tau);
    lamp.y = approach(lamp.y, t.y, dt, tau);
    lamp.z = approach(lamp.z, t.z, dt, tau);
    // The pool travels a little behind the lamp, like a soft follow spot.
    const ptau = reduced ? 0.04 : (settings.follow && focus ? 0.9 : 0.6);
    pool.x = approach(pool.x, t.px, dt, ptau);
    pool.y = approach(pool.y, t.py, dt, ptau);
    pool.rx = approach(pool.rx, t.rx, dt, ptau);
    pool.ry = approach(pool.ry, t.ry, dt, ptau);
    const after = lamp.x + lamp.y + lamp.z + pool.x + pool.y + pool.rx + pool.ry;
    const travel = Math.abs(after - before) > 0.05 ||
        Math.abs(lamp.x - t.x) + Math.abs(lamp.y - t.y) + Math.abs(pool.y - t.py) > 0.5;
    // Focus eases in over about a second; switching panes in a split keeps a faint pool.
    const focusTarget = focus ? 1 : multi ? 0.14 : 0;
    const cfg = reduced ? calm({ stiffness: 40 }) : { stiffness: 9, damping: 6 };
    const easing = stepSpring(focusSpring, focusTarget, dt, cfg);
    return travel || easing;
}

function sceneValues(viewport, count, dpr, tierName) {
    const p = preset();
    if (!palette) palette = readPalette();
    const pal = palette;
    const light = LIGHTS.find((l) => l.id === settings.light) || LIGHTS[0];
    // A lamp tinted, not coloured: mostly white with a quarter of the
    // temperature's cast, so theme colours survive under it.
    const bb = blackBody(light.kelvin);
    const tinted = bb.map((c) => 0.76 + 0.24 * c);
    const lum = luminance(tinted);
    const colour = tinted.map((c) => c / lum);
    // Normalise so a flat surface at the pool's centre receives exactly 1:
    // theme colours come out as themselves where you are looking.
    const dz = lamp.z - 5;
    const dx = lamp.x - pool.x;
    const dy = lamp.y - pool.y;
    const dist = Math.hypot(dx, dy, dz);
    const ndl = dz / dist;
    const falloff = 1 / (1 + (dist * dist) / (2400 * 2400));
    const amb = p.ambient;
    const gain = (1 - amb) / Math.max(ndl * falloff, 0.05);
    const bd = backdropStyle() !== 'none';
    const bdSettings = getBackdrop();
    const glass = settings.id === 'glass';
    const frost = glass ? (bd ? 0.15 + 0.75 * (bdSettings.paper - 0.4) / 0.6 : 0.62) : 0;
    const neck = paneDynamics.neck;
    let accent = pal.accent;
    if (settings.id === 'analog') {
        // Instrument indicators glow amber unless the theme has a vivid accent.
        const max = Math.max(...accent), min = Math.min(...accent);
        if (max - min < 0.12 || max < 0.12) accent = [1.0, 0.42, 0.06];
    }
    const focusAmount = focusSpring.value;
    const floor = p.focusFloor || (pal.dark ? [0.2, 0.3] : [0.3, 0.42]);
    const fl = paneDynamics.flash;
    return {
        size: viewport,
        count,
        material: (materialById(settings.id) || { gpu: 0 }).gpu,
        lamp: [lamp.x, lamp.y, lamp.z, p.lampRadius],
        lampColor: [colour[0] * gain, colour[1] * gain, colour[2] * gain, amb],
        pool: [pool.x, pool.y, pool.rx, pool.ry],
        focus: [Math.max(0, Math.min(1.2, focusAmount)), 220, floor[0], floor[1]],
        desk: [...pal.desk, bd ? 1 : 0],
        paper: [...pal.paper, bd ? (glass ? 1 : bdSettings.paper) : 1],
        shelf: [...pal.shelf, pal.dark ? 1 : 0],
        accent: [...accent, dpr],
        ink: [...pal.ink, 0],
        neck: [neck.x, neck.y, neck.strength, neck.reach],
        quality: [tierName === 'high' ? 1 : 0, glass ? (tierName === 'high' ? 7 : 5) : 0, frost, fl.t < 1 ? fl.t : 0],
        flash: fl.rect
    };
}

// ------------------------------------------------------------ e-ink refresh

// The refresh lasts about a third of a second; see einkRefresh in shade.wgsl.
const FLASH_SECONDS = 0.34;

function stepFlash(dt) {
    const fl = paneDynamics.flash;
    if (fl.t >= 1) return false;
    fl.t = Math.min(1, fl.t + Math.min(dt, 1 / 30) / FLASH_SECONDS);
    return true;
}

// The whole screen redraws when the layout changes at once: entering or
// leaving focus mode, switching to E-ink.
function refreshScreen() {
    refreshRegion({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });
}

export function refreshRegion(box) {
    if (settings.id !== 'eink' || reducedMotion.matches || !gpuDrawn) return;
    const fl = paneDynamics.flash;
    fl.rect = [(box.left + box.right) / 2, (box.top + box.bottom) / 2, (box.right - box.left) / 2, (box.bottom - box.top) / 2];
    fl.t = 0;
    onChange();
}

// ------------------------------------------------------------ the frame

let currentDpr = 0;
let currentSize = null;

const provider = {
    active() {
        return settings.id !== 'off' && gpuSupported();
    },

    async prepare(gs, output) {
        renderer = createRenderer(gs);
        await renderer.prewarm(output);
    },

    frame({ gs, output, dt, now, sizeFor }) {
        if (!renderer) renderer = createRenderer(gs);
        const viewport = [window.innerWidth, window.innerHeight];
        const tierName = gs.quality || 'low';
        const tier = renderer.tier(tierName);
        const dpr = Math.min(window.devicePixelRatio || 1, tier.dpr);
        const size = sizeFor(dpr);
        if (dpr !== currentDpr || !currentSize || size[0] !== currentSize[0] || size[1] !== currentSize[1]) {
            output.resize(size);
            currentDpr = dpr;
            currentSize = size;
            dirty = true;
        }
        const reduced = reducedMotion.matches;
        const paneMoving = paneDynamics.step(dt, preset(), reduced);
        const flashing = stepFlash(dt);
        const lightMoving = stepLight(dt, viewport, reduced);
        const style = backdropStyle();
        const backdropOn = style !== 'none';
        // E-ink holds the background still: it changes only when the page redraws.
        const backdropLive = backdropOn && !preset().still;
        const due = backdropLive && now - lastDraw >= 1000 / BACKDROP_FPS - 4;
        const tracked = tracker.step(dt, { preset: preset(), activePane, reduced, viewport });
        const moving = tracked.moving || lightMoving || paneMoving || flashing;
        if (debugRecords) window.__moving = { tracked: tracked.moving, light: lightMoving, panes: paneMoving, focus: focusSpring.value, lamp: [lamp.x, lamp.y, lamp.z].map(Math.round) };

        let backdropAnimating = false;
        if (!dirty && !moving && !due) {
            // Only the background is moving and it is not due yet.
            return { moving: false, drew: false, backdropAnimating: backdropLive, fps: BACKDROP_FPS };
        }
        let bd = null;
        if (backdropOn) {
            const floorSize = [Math.max(1, Math.round(viewport[0] * tier.floor)), Math.max(1, Math.round(viewport[1] * tier.floor))];
            const bdDt = lastDraw ? Math.min((now - lastDraw) / 1000, 0.1) : dt;
            bd = backdropFrame(gs, bdDt, floorSize);
            backdropAnimating = !!(bd && bd.animating) && backdropLive;
        }
        const values = sceneValues(viewport, tracked.count, dpr, tierName);
        // The light map depends on the surfaces, the lamp and the material only.
        const lightKey = values.material + '|' + values.lamp.map((x) => x.toFixed(1)).join(',') + '|' + tracked.count + '|' +
            hashRecords(tracked.data, tracked.count) + '|' + values.size.join('x') + '|' + tierName;
        gs.vgpu.frame(gs.gpu, (f) => {
            renderer.encode(f, output, { values, records: tracked.data, count: tracked.count, backdrop: bd, lightKey, tierName, viewport });
        });
        lastDraw = now;
        dirty = false;
        if (debugRecords) window.__records = Array.from({ length: tracked.count }, (_, i) => Array.from(tracked.data.subarray(i * 20, i * 20 + 8)).map((v) => Math.round(v * 10) / 10));
        if (!gpuDrawn) {
            gpuDrawn = true;
            applyCss();
        }
        document.getElementById('backdrop').hidden = false;
        return { moving, drew: true, backdropAnimating, fps: BACKDROP_FPS };
    }
};

function hashRecords(data, count) {
    // Cheap rolling hash over the geometry that affects shadows (box, shape, lift).
    let h = 2166136261;
    for (let i = 0; i < count; i++) {
        const at = i * 20;
        for (let k = 0; k < 16; k++) {
            if (k === 8 || k === 9) continue; // hover/press: drawn, but too small to move shadows much
            h = Math.imul(h ^ Math.round(data[at + k] * 8), 16777619);
        }
    }
    return (h >>> 0).toString(36);
}

// ------------------------------------------------------------ public API

export function initMaterial() {
    tracker = createTracker(onChange);
    setMaterialProvider(provider);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('pointerdown', (e) => {
        const pane = e.target && e.target.closest && e.target.closest('#entry-content .entry-pane');
        if (pane) setActivePane(pane);
    }, true);
    document.addEventListener('selectionchange', trackCaret);
    // A page turn: opening, closing or rearranging notes redraws the note area.
    const editor = document.getElementById('entry-content');
    const isPage = (n) => n.nodeType === 1 && (n.classList.contains('entry-pane') || n.classList.contains('split-horizontal') || n.classList.contains('empty-state'));
    new MutationObserver((records) => {
        if (settings.id !== 'eink') return;
        for (const r of records) {
            if (Array.from(r.addedNodes).some(isPage) || Array.from(r.removedNodes).some(isPage)) {
                refreshRegion(editor.getBoundingClientRect());
                return;
            }
        }
    }).observe(editor, { childList: true, subtree: true });
    let wasFocus = document.body.classList.contains('sidebar-collapsed');
    new MutationObserver(() => {
        const focus = document.body.classList.contains('sidebar-collapsed');
        if (focus !== wasFocus) {
            wasFocus = focus;
            refreshScreen();
        }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    reducedMotion.addEventListener('change', onChange);
    darkQuery.addEventListener('change', () => {
        palette = null;
        onChange();
    });
    onGpuFail(() => {
        gpuDrawn = false;
        renderer = null;
        applyCss();
    });
    if (urlMaterial && materialById(urlMaterial)) settings.id = urlMaterial;
    applyCss();
    onChange();
}

export function getMaterial() {
    return { ...settings };
}

// `restoring` is true when the values come from saved notes: an address
// like ?material=glass still wins for this visit.
export function setMaterial(partial, restoring) {
    const clean = sanitize(partial);
    if (restoring && urlMaterial && materialById(urlMaterial)) delete clean.id;
    const next = { ...settings, ...clean };
    const changed = next.id !== settings.id;
    settings = next;
    if (changed && renderer) renderer.invalidateLight();
    applyCss();
    if (changed && !restoring) refreshScreen();
    onChange();
    return getMaterial();
}

// Call after the theme (or the system light/dark setting) changes.
export function refreshMaterialColors() {
    palette = null;
    onChange();
}

export function materialUsesGpu() {
    return gpuSupported();
}

export function activeWorkspacePane() {
    return ensureActivePane();
}

function sanitize(p) {
    const out = {};
    if (!p || typeof p !== 'object') return out;
    if (materialById(p.id)) out.id = p.id;
    if (LIGHTS.some((l) => l.id === p.light)) out.light = p.light;
    if (typeof p.follow === 'boolean') out.follow = p.follow;
    return out;
}
