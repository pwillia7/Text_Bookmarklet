// Animated backgrounds drawn with vgpu (WebGPU) behind the notes UI.
//
// vgpu is WebGPU-only, so browsers without navigator.gpu (and any GPU failure)
// fall back to a static CSS gradient in the same palette. The animation runs at
// a capped frame rate, stops while the tab is hidden, and freezes when the user
// prefers reduced motion or turns animation off.

import meshShader from './shaders/mesh.wgsl';
import auroraShader from './shaders/aurora.wgsl';
import marbleShader from './shaders/marble.wgsl';
import contoursShader from './shaders/contours.wgsl';

export const STYLES = [
    { id: 'none', name: 'None' },
    { id: 'mesh', name: 'Mesh', shader: meshShader },
    { id: 'aurora', name: 'Aurora', shader: auroraShader },
    { id: 'marble', name: 'Marble', shader: marbleShader },
    { id: 'contours', name: 'Contours', shader: contoursShader }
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
    style: 'none',
    palette: 'theme',
    speed: 1,          // 0 to 3
    intensity: 0.7,    // 0 to 1, how strongly the accents show over the base color
    paper: 0.82,       // 0.4 to 1, opacity of the note surfaces over the background
    animate: true
});

const FPS = 30;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let settings = { ...DEFAULTS };
let paletteSource = () => ['#f8f7f6', '#c9c8c7', '#949392', '#66615e'];
let canvas = null;
let gpuState = null;     // { gpu, surface, effects: Map }
let gpuFailed = !('gpu' in navigator);
let loop = null;
let elapsed = 0;
let lastTick = 0;
let initPromise = null;

function hexToRgba(hex) {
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

function applyCss() {
    const root = document.documentElement;
    const [c0, c1, c2, c3] = currentColors();
    const on = settings.style !== 'none';
    root.classList.toggle('has-backdrop', on);
    root.classList.toggle('backdrop-fallback', on && gpuFailed);
    root.style.setProperty('--paper-alpha', String(Math.round(settings.paper * 100)) + '%');
    root.style.setProperty('--bd-k', String(settings.intensity));
    root.style.setProperty('--bd-0', c0);
    root.style.setProperty('--bd-1', c1);
    root.style.setProperty('--bd-2', c2);
    root.style.setProperty('--bd-3', c3);
    if (canvas) canvas.hidden = !on || gpuFailed;
    window.dispatchEvent(new Event('backdropchange'));
}

async function ensureGpu() {
    if (gpuState || gpuFailed) return gpuState;
    if (!initPromise) {
        initPromise = (async () => {
            const vgpu = await import('vgpu');
            const { init, surface, effect } = vgpu;
            const gpu = await init({ powerPreference: 'low-power', label: 'backdrop' });
            gpu.onError((err) => {
                console.error('Background shader error:', err);
                fail();
            });
            gpu.lost.then((info) => {
                if (gpuState && gpuState.gpu === gpu) {
                    console.warn('GPU device lost:', info && info.message);
                    fail();
                }
            });
            const surf = surface(gpu, canvas, { dpr: [1, 1], label: 'backdrop' });
            const effects = new Map();
            for (const s of STYLES) {
                if (!s.shader) continue;
                effects.set(s.id, effect(gpu, s.shader, { label: s.id }));
            }
            gpuState = { gpu, surface: surf, effects, frameLoop: vgpu.frameLoop };
            return gpuState;
        })().catch((err) => {
            console.warn('WebGPU unavailable, using the CSS background instead:', err);
            fail();
            return null;
        });
    }
    return initPromise;
}

function fail() {
    gpuFailed = true;
    stopLoop();
    if (gpuState) {
        try { gpuState.gpu.dispose(); } catch (e) { /* already gone */ }
        gpuState = null;
    }
    applyCss();
}

function stopLoop() {
    if (loop) {
        loop.stop();
        loop = null;
    }
}

async function render() {
    applyCss();
    if (settings.style === 'none') {
        stopLoop();
        return;
    }
    const state = await ensureGpu();
    if (!state) return;
    stopLoop();
    if (document.hidden) return;

    const fx = state.effects.get(settings.style);
    const [c0, c1, c2, c3] = currentColors().map(hexToRgba);
    const animating = isAnimating();
    lastTick = performance.now();

    // A frozen background still ticks a few times a second so it keeps up with resizes.
    loop = state.frameLoop(state.gpu, (frame) => {
        const now = performance.now();
        if (animating) elapsed += Math.min(now - lastTick, 100) / 1000 * settings.speed;
        lastTick = now;
        const [w, h] = state.surface.size;
        fx.set({ params: { c0, c1, c2, c3, resolution: [w, h], time: elapsed + 20, intensity: settings.intensity } });
        frame.pass(state.surface, fx);
    }, { fps: animating ? FPS : 4 });
}

export function initBackdrop(el, getThemePalette) {
    canvas = el;
    if (getThemePalette) paletteSource = getThemePalette;
    document.addEventListener('visibilitychange', render);
    reducedMotion.addEventListener('change', render);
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
    return !gpuFailed;
}

function sanitize(p) {
    const out = {};
    if (!p || typeof p !== 'object') return out;
    if (STYLES.some((s) => s.id === p.style)) out.style = p.style;
    if (PALETTES.some((s) => s.id === p.palette)) out.palette = p.palette;
    const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
    const speed = num(p.speed, 0, 3); if (speed !== undefined) out.speed = speed;
    const intensity = num(p.intensity, 0, 1); if (intensity !== undefined) out.intensity = intensity;
    const paper = num(p.paper, 0.4, 1); if (paper !== undefined) out.paper = paper;
    if (typeof p.animate === 'boolean') out.animate = p.animate;
    return out;
}
