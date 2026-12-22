// One vgpu context for the whole app.
//
// The animated backgrounds and the material workspace draw into the same
// canvas with the same device. vgpu is only imported once something needs
// it, and any failure (no WebGPU, no adapter, a lost device, a shader error)
// flips the app to its CSS fallbacks for the rest of the session.
//
// `?gpu=0` in the address forces the CSS fallbacks, for comparison and for
// devices where the GPU path misbehaves.

const params = new URLSearchParams(location.search);
const forcedOff = params.get('gpu') === '0';

let failed = forcedOff || !('gpu' in navigator);
let promise = null;
let state = null;
const failListeners = new Set();

export function gpuSupported() {
    return !failed;
}

export function onGpuFail(cb) {
    failListeners.add(cb);
    return () => failListeners.delete(cb);
}

export function failGpu(reason) {
    if (failed) return;
    failed = true;
    if (reason) console.warn('Falling back to CSS rendering:', reason);
    const s = state;
    state = null;
    failListeners.forEach((cb) => {
        try { cb(reason); } catch (e) { console.error(e); }
    });
    if (s) {
        try { s.gpu.dispose(); } catch (e) { /* already gone */ }
    }
}

// Resolves to { gpu, vgpu, info } or null when WebGPU can't be used.
export function acquireGpu() {
    if (failed) return Promise.resolve(null);
    if (state) return Promise.resolve(state);
    if (!promise) {
        promise = (async () => {
            const vgpu = await import('vgpu');
            // Integrated graphics are plenty for this, and cheaper on battery.
            const gpu = await vgpu.init({ powerPreference: 'low-power', label: 'notes' });
            gpu.onError((err) => {
                console.error('GPU error:', err);
                failGpu(err && err.message);
            });
            gpu.lost.then((info) => {
                if (state && state.gpu === gpu) failGpu('device lost: ' + (info && info.message));
            });
            const native = gpu.gpu;
            const info = (native && native.adapterInfo) || {};
            state = { gpu, vgpu, info };
            return state;
        })().catch((err) => {
            failGpu(err && err.message ? err.message : String(err));
            return null;
        });
    }
    return promise;
}

// A first guess at how much rendering the device can afford: low for
// software adapters and small machines (most Chromebooks), high otherwise.
// The renderer also steps down once if frames run slow.
export function initialQuality(info) {
    const q = params.get('quality');
    if (q === 'low' || q === 'high') return q;
    const arch = ((info && (info.architecture || '')) + ' ' + (info && (info.vendor || '')) + ' ' + (info && (info.description || ''))).toLowerCase();
    if (/swiftshader|llvmpipe|lavapipe|software/.test(arch)) return 'low';
    const cores = navigator.hardwareConcurrency || 4;
    const memory = navigator.deviceMemory || 8;
    if (cores <= 4 || memory <= 4) return 'low';
    return 'high';
}
