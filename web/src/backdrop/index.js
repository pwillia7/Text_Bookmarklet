// Animated backgrounds drawn with vgpu (WebGPU) behind the notes UI.
//
// vgpu is WebGPU-only, so browsers without navigator.gpu (and any GPU failure)
// fall back to a static CSS gradient in the same palette. The animation runs at
// a capped frame rate, stops while the tab is hidden, and freezes when the user
// prefers reduced motion or turns animation off. While animating, the
// patterns also react to the cursor, as strongly as the Cursor setting says.
//
// This module owns the settings and the shaders, not the canvas: the shared
// stage (../workspace/stage.js) draws the background each frame, straight to
// the canvas in the classic look or into the material workspace's floor.

import meshShader from './shaders/mesh.wgsl';
import auroraShader from './shaders/aurora.wgsl';
import marbleShader from './shaders/marble.wgsl';
import bokehShader from './shaders/bokeh.wgsl';
import { gpuSupported, onGpuFail } from '../gpu/context.js';
import { initStage, requestRender } from '../workspace/stage.js';

export const STYLES = [
    { id: 'none', name: 'None' },
    { id: 'mesh', name: 'Mesh', shader: meshShader },
    { id: 'aurora', name: 'Aurora', shader: auroraShader },
    { id: 'marble', name: 'Marble', shader: marbleShader },
    { id: 'bokeh', name: 'Bokeh', shader: bokehShader }
];

// 'theme' derives colors from the active theme; the rest are fixed palettes.
export const PALETTES = [
    { id: 'theme', name: 'Match theme' },
    { id: 'dusk', name: 'Dusk', colors: ['#1d1b2f', '#4b3b8f', '#c2577a', '#f2a65a'] },
    { id: 'ocean', name: 'Ocean', colors: ['#0b2233', '#0f5e7a', '#2bb3b1', '#a8e6cf'] },
    { id: 'sunrise', name: 'Sunrise', colors: ['#fff4e6', '#ffc6a5', '#f88f9b', '#9b8cf2'] },
    { id: 'meadow', name: 'Meadow', colors: ['#f1faf5', '#bde8d4', '#7cc6b4', '#5b8fb9'] }
];

export const DEFAULTS = Object.freeze({
    style: 'bokeh',
    palette: 'ocean',
    speed: 1,          // 0 to 3
    intensity: 0.7,    // 0 to 1, how strongly the accents show over the base color
    paper: 0.4,        // 0.4 to 1, opacity of the note surfaces over the background
    animate: true,
    reaction: 1        // 0 to 2, how strongly the pattern reacts to the cursor (0 = not at all)
});

// Settings saved before Contours was replaced by Bokeh.
const RENAMED_STYLES = { contours: 'bokeh' };

export const FPS = 30;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let settings = { ...DEFAULTS };
let paletteSource = () => ['#f8f7f6', '#c9c8c7', '#949392', '#66615e'];
let effects = null;      // { gpu, map: Map(style -> Effect) }
let elapsed = 0;

// The cursor, eased so the patterns follow it smoothly. Positions are in
// uv (0..1 across the window, top-left origin).
const cursor = { x: 0.5, y: 0.5, targetX: 0.5, targetY: 0.5, presence: 0, stir: 0, inside: false, seen: false };

function onPointerMove(e) {
    if (e.pointerType === 'touch' && e.buttons === 0) return;
    cursor.targetX = e.clientX / Math.max(1, window.innerWidth);
    cursor.targetY = e.clientY / Math.max(1, window.innerHeight);
    if (!cursor.seen) {
        cursor.x = cursor.targetX;
        cursor.y = cursor.targetY;
        cursor.seen = true;
    }
    cursor.inside = true;
    if (followsCursor()) requestRender();
}

function onPointerGone() {
    cursor.inside = false;
}

// Advance the eased cursor by dt seconds.
function stepCursor(dt, enabled) {
    const follow = 1 - Math.exp(-dt * 7);
    const dx = (cursor.targetX - cursor.x) * follow;
    const dy = (cursor.targetY - cursor.y) * follow;
    cursor.x += dx;
    cursor.y += dy;
    // Speed in window-widths per second, turned into a 0..1 "stir" that
    // rises quickly and settles over about a second.
    const speed = dt > 0 ? Math.hypot(dx, dy) / dt : 0;
    const stirTarget = Math.min(1, speed * 0.6);
    const stirRate = stirTarget > cursor.stir ? 8 : 1.2;
    cursor.stir += (stirTarget - cursor.stir) * (1 - Math.exp(-dt * stirRate));
    const presenceTarget = enabled && cursor.inside ? 1 : 0;
    cursor.presence += (presenceTarget - cursor.presence) * (1 - Math.exp(-dt * 3));
}

export function hexToRgba(hex) {
    let h = hex.replace('#', '').trim();
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
}

function currentColors() {
    const p = PALETTES.find((x) => x.id === settings.palette);
    return (p && p.colors) || paletteSource();
}

function isAnimating() {
    return settings.animate && !reducedMotion.matches && settings.speed > 0;
}

function followsCursor() {
    return settings.style !== 'none' && isAnimating() && settings.reaction > 0;
}

function applyCss() {
    const root = document.documentElement;
    const [c0, c1, c2, c3] = currentColors();
    const on = settings.style !== 'none';
    root.classList.toggle('has-backdrop', on);
    root.classList.toggle('backdrop-fallback', on && !gpuSupported());
    root.style.setProperty('--paper-alpha', String(Math.round(settings.paper * 100)) + '%');
    root.style.setProperty('--bd-k', String(settings.intensity));
    root.style.setProperty('--bd-0', c0);
    root.style.setProperty('--bd-1', c1);
    root.style.setProperty('--bd-2', c2);
    root.style.setProperty('--bd-3', c3);
    window.dispatchEvent(new Event('backdropchange'));
}

function render() {
    applyCss();
    requestRender();
}

// What the stage needs to draw the background this frame, or null when
// there is none. Advances the pattern's clock by dt seconds.
export function backdropFrame(gs, dt, size) {
    if (settings.style === 'none') return null;
    if (!effects || effects.gpu !== gs.gpu) {
        const map = new Map();
        for (const s of STYLES) {
            if (s.shader) map.set(s.id, gs.vgpu.effect(gs.gpu, s.shader, { label: s.id }));
        }
        effects = { gpu: gs.gpu, map };
    }
    const fx = effects.map.get(settings.style);
    const animating = isAnimating();
    if (animating) elapsed += dt * settings.speed;
    const follow = followsCursor();
    if (follow) {
        stepCursor(dt, true);
    } else {
        cursor.presence = 0;
        cursor.stir = 0;
    }
    const [c0, c1, c2, c3] = currentColors().map(hexToRgba);
    fx.set({
        params: {
            c0, c1, c2, c3,
            resolution: size,
            time: elapsed + 20,
            intensity: settings.intensity,
            pointer: [cursor.x, cursor.y],
            presence: cursor.presence * settings.reaction,
            stir: cursor.stir
        }
    });
    // While the cursor's influence is still easing out, keep drawing.
    const settling = cursor.presence > 0.002 || cursor.stir > 0.002;
    return { fx, animating: animating || settling, fps: FPS };
}

export function backdropStyle() {
    return settings.style;
}

export function initBackdrop(el, getThemePalette) {
    if (getThemePalette) paletteSource = getThemePalette;
    initStage(el);
    onGpuFail(applyCss);
    document.addEventListener('visibilitychange', render);
    reducedMotion.addEventListener('change', render);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerGone);
    window.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') onPointerGone(); });
    window.addEventListener('blur', onPointerGone);
    applyCss();
}

export function getBackdrop() {
    return { ...settings };
}

export function setBackdrop(partial) {
    settings = { ...settings, ...sanitize(partial) };
    render();
    return getBackdrop();
}

// Call after the theme (or the system light/dark setting) changes.
export function refreshBackdropColors() {
    render();
}

export function backdropUsesGpu() {
    return gpuSupported();
}

function sanitize(p) {
    const out = {};
    if (!p || typeof p !== 'object') return out;
    const style = RENAMED_STYLES[p.style] || p.style;
    if (STYLES.some((s) => s.id === style)) out.style = style;
    if (PALETTES.some((s) => s.id === p.palette)) out.palette = p.palette;
    const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
    const speed = num(p.speed, 0, 3); if (speed !== undefined) out.speed = speed;
    const intensity = num(p.intensity, 0, 1); if (intensity !== undefined) out.intensity = intensity;
    const paper = num(p.paper, 0.4, 1); if (paper !== undefined) out.paper = paper;
    if (typeof p.animate === 'boolean') out.animate = p.animate;
    const reaction = num(p.reaction, 0, 2); if (reaction !== undefined) out.reaction = reaction;
    // Saved before the Cursor slider replaced the "React to cursor" checkbox.
    if (p.pointer === false) out.reaction = 0;
    return out;
}
