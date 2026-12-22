// The one canvas behind the interface, and when it draws.
//
// Rendering is on demand. Anything that changes what the canvas shows calls
// requestRender(); a frame then runs on the next animation frame, and keeps
// running only while something is still moving (a spring settling, a pane
// flying into place, an animated background). An idle page draws nothing.
// Hidden tabs never draw.
//
// Two modes share the canvas:
//   classic    the background shader straight to the canvas, 1x DPR
//   material   the workspace renderer, with the background as its floor

import { acquireGpu, gpuSupported, onGpuFail, failGpu, initialQuality } from '../gpu/context.js';
import { backdropFrame, backdropStyle } from '../backdrop/index.js';

let canvas = null;
let gs = null;
let output = null;
let starting = null;
let raf = 0;
let lastTick = 0;
let lastBackdropDraw = 0;
let material = null;   // { active(), wantsGpu(), frame(ctx) } from ./index.js
let classicSize = null;

// ?capture=1: for headless testing, where a WebGPU canvas may not be able
// to present (software adapters without a compositor path). Frames render
// to an offscreen target and are copied into a 2D canvas laid over the
// real one. Never used otherwise.
const captureMode = new URLSearchParams(location.search).get('capture') === '1';
let capture = null; // { target, canvas, ctx, busy, size }
let captureInflight = false;

function captureTarget(size) {
    if (!capture) {
        const c = document.createElement('canvas');
        c.className = 'backdrop';
        c.setAttribute('aria-hidden', 'true');
        canvas.after(c);
        capture = { target: null, canvas: c, ctx: c.getContext('2d'), busy: false, size: [0, 0] };
    }
    if (!capture.target) {
        capture.target = gs.vgpu.target(gs.gpu, { size, format: output.format, label: 'capture' });
    } else if (capture.size[0] !== size[0] || capture.size[1] !== size[1]) {
        capture.target.resize(size);
    }
    capture.size = size;
    capture.canvas.hidden = canvas.hidden;
    return capture.target;
}

async function captureRead() {
    if (!capture) return;
    if (capture.busy) {
        capture.pending = true;
        return;
    }
    capture.busy = true;
    capture.pending = false;
    try {
        const device = gs.gpu.gpu;
        const [w, h] = capture.size;
        const bpr = Math.ceil((w * 4) / 256) * 256;
        const buf = device.createBuffer({ size: bpr * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        const enc = device.createCommandEncoder();
        enc.copyTextureToBuffer({ texture: capture.target.color.gpu }, { buffer: buf, bytesPerRow: bpr }, [w, h]);
        device.queue.submit([enc.finish()]);
        await buf.mapAsync(GPUMapMode.READ);
        const src = new Uint8Array(buf.getMappedRange());
        const img = capture.ctx.createImageData(w, h);
        const bgra = output.format.startsWith('bgra');
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = y * bpr + x * 4, o = (y * w + x) * 4;
                img.data[o] = src[i + (bgra ? 2 : 0)];
                img.data[o + 1] = src[i + 1];
                img.data[o + 2] = src[i + (bgra ? 0 : 2)];
                img.data[o + 3] = 255;
            }
        }
        buf.unmap();
        buf.destroy();
        capture.canvas.width = w;
        capture.canvas.height = h;
        capture.ctx.putImageData(img, 0, 0);
        capture.canvas.hidden = false;
        window.__captured = (window.__captured || 0) + 1;
    } finally {
        capture.busy = false;
    }
    // A frame drawn while this one was being read: read again, so the last frame always shows.
    if (capture.pending) captureRead();
}

// Frame-time health: if animated frames run slow, step down once.
const health = { samples: [], downgraded: false };

export function setMaterialProvider(provider) {
    material = provider;
}

export function initStage(el) {
    canvas = el;
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) requestRender();
    });
    onGpuFail(() => {
        if (canvas) canvas.hidden = true;
        output = null;
        gs = null;
    });
}

export function stageGpu() {
    return gs;
}

export function requestRender() {
    if (!canvas || raf || document.hidden) return;
    raf = requestAnimationFrame(tick);
}

async function start() {
    const state = await acquireGpu();
    if (!state) return false;
    gs = state;
    gs.quality = initialQuality(state.info);
    try {
        output = gs.vgpu.surface(gs.gpu, canvas, { autoResize: false, dpr: 1, label: 'stage' });
    } catch (err) {
        failGpu(err && err.message);
        return false;
    }
    if (material && material.prepare) {
        try {
            await material.prepare(gs, output);
        } catch (err) {
            console.error('Workspace shaders failed to compile:', err && err.where, String(err && err.cause && (err.cause.message || err.cause)));
            failGpu(err && err.message);
            return false;
        }
    }
    return true;
}

// In capture mode the workspace draws into the capture target, sized as the surface would be.
function captureOutput() {
    return {
        get format() { return output.format; },
        resize(size) { captureTarget(size); },
        get dest() { return capture && capture.target; }
    };
}

function sizeFor(dpr) {
    const w = Math.max(1, Math.round(window.innerWidth * dpr));
    const h = Math.max(1, Math.round(window.innerHeight * dpr));
    return [w, h];
}

function recordHealth(dt, animating) {
    if (health.downgraded || !animating || !gs || gs.quality !== 'high') return;
    health.samples.push(dt);
    if (health.samples.length < 45) return;
    const sorted = health.samples.slice().sort((a, b) => a - b);
    const p75 = sorted[Math.floor(sorted.length * 0.75)];
    health.samples.length = 0;
    // Under ~36 fps at the 75th percentile while animating: go cheaper.
    if (p75 > 0.028) {
        health.downgraded = true;
        gs.quality = 'low';
        console.info('Workspace rendering stepped down to the low quality tier.');
    }
}

function tick(now) {
    raf = 0;
    const matOn = !!(material && material.active());
    const style = backdropStyle();
    if (!gpuSupported() || (!matOn && style === 'none')) {
        if (canvas) canvas.hidden = true;
        lastTick = 0;
        return;
    }
    if (!gs || !output) {
        if (!starting) {
            starting = start().then((ok) => {
                starting = null;
                if (ok) requestRender();
            });
        }
        return;
    }
    const dt = lastTick ? Math.min(now - lastTick, 100) / 1000 : 1 / 60;
    lastTick = now;

    let again = false;
    let backdropDelay = 0;
    try {
        if (matOn && captureMode && captureInflight) {
            // No swapchain throttles offscreen frames: wait for the last one.
            requestRender();
            return;
        }
        if (matOn) {
            const out = captureMode ? captureOutput() : output;
            const result = material.frame({ gs, output: out, dt, now, sizeFor });
            if (captureMode && result.drew) {
                window.__frames = (window.__frames || 0) + 1;
                captureInflight = true;
                gs.gpu.gpu.queue.onSubmittedWorkDone().then(() => { captureInflight = false; });
                captureRead().catch((e) => console.error('capture failed', e));
            }
            again = result.moving;
            if (result.backdropAnimating) backdropDelay = 1000 / result.fps;
            recordHealth(dt, result.moving || result.backdropAnimating);
        } else {
            // Classic: the background alone, at 1x and 30 fps, as before.
            const size = sizeFor(1);
            if (!classicSize || classicSize[0] !== size[0] || classicSize[1] !== size[1]) {
                output.resize(size);
                classicSize = size;
            }
            if (now - lastBackdropDraw >= 1000 / 30 - 4 || !lastBackdropDraw) {
                const bd = backdropFrame(gs, Math.min((now - (lastBackdropDraw || now)) / 1000 || dt, 0.1), size);
                lastBackdropDraw = now;
                if (bd) {
                    gs.vgpu.frame(gs.gpu, (f) => f.pass({ target: output, clear: [0, 0, 0, 1] }, bd.fx));
                    if (bd.animating) backdropDelay = 1000 / bd.fps;
                }
            } else {
                backdropDelay = 1;
            }
            canvas.hidden = false;
        }
    } catch (err) {
        console.error('Render failed:', err);
        failGpu(err && err.message);
        return;
    }
    if (matOn) classicSize = null;
    if (again) {
        requestRender();
    } else if (backdropDelay) {
        // Throttled: the next frame comes when the background is due.
        requestRender();
    } else {
        lastTick = 0;
        lastBackdropDraw = 0;
    }
}

// Reads the canvas back right after a frame, for screenshots in tests.
export function stageCanvas() {
    return canvas;
}
