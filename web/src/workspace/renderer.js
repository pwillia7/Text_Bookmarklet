// GPU resources and passes for the material workspace. All of it lives on
// the shared context and draws into the shared canvas.
//
// Per frame, at most three passes in one submit:
//   floor  the animated background, at reduced resolution (it is soft),
//          only when a background is on
//   light  analytic soft shadows, occlusion and caustics at reduced
//          resolution, only when the surfaces or the lamp changed
//   shade  every surface, lit, at the material's device pixel ratio
// The surface records live in one storage buffer both passes read; the
// scene values are one shared uniform block.

import lightShader from './shaders/light.wgsl';
import shadeShader from './shaders/shade.wgsl';
import { MAX_SURFACES, SURFACE_FLOATS } from './tracker.js';

const TIERS = {
    high: { light: 0.5, floor: 0.5, dpr: 1.5 },
    low: { light: 0.34, floor: 0.34, dpr: 1 }
};

function scaled(size, k) {
    return [Math.max(1, Math.round(size[0] * k)), Math.max(1, Math.round(size[1] * k))];
}

export function createRenderer(gs) {
    const { gpu, vgpu } = gs;
    const bytes = MAX_SURFACES * SURFACE_FLOATS * 4;
    const surfs = vgpu.storage(gpu, bytes, 'read');
    const zero = [0, 0, 0, 0];
    const scene = vgpu.uniforms(gpu, {
        size: [1, 1], count: 0, material: 0,
        lamp: zero, lampColor: zero, pool: zero, focus: zero, desk: zero, paper: zero,
        shelf: zero, accent: zero, ink: zero, neck: zero, quality: zero, flash: zero
    });
    const samp = vgpu.sampler(gpu, { minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    const lightTarget = vgpu.target(gpu, { size: [1, 1], format: 'rgba8unorm', label: 'workspace-light' });
    const floorTarget = vgpu.target(gpu, { size: [1, 1], format: 'rgba8unorm', label: 'workspace-floor' });
    const blank = vgpu.target(gpu, { size: [1, 1], format: 'rgba8unorm', label: 'workspace-no-floor' });
    const light = vgpu.effect(gpu, lightShader, { label: 'workspace-light', set: { surfs, scene } });
    const shade = vgpu.effect(gpu, shadeShader, { label: 'workspace-shade', set: { surfs, scene, lightMap: lightTarget, floorTex: blank, samp } });

    let lastLightKey = null;
    let lightSize = [1, 1];
    let floorSize = [1, 1];
    let floorBound = null;

    return {
        tier(name) {
            return TIERS[name] || TIERS.low;
        },

        async prewarm(output) {
            await Promise.all([
                light.compile(lightTarget),
                shade.compile({ colors: [output.format] })
            ]);
        },

        // values: the scene uniform block; records: Float32Array; count;
        // backdrop: the background's frame state or null; lightKey: a string
        // that changes whenever the light map must be redrawn.
        encode(f, output, { values, records, count, backdrop, lightKey, tierName, viewport }) {
            const tier = TIERS[tierName] || TIERS.low;
            const nextLight = scaled(viewport, tier.light);
            if (nextLight[0] !== lightSize[0] || nextLight[1] !== lightSize[1]) {
                lightTarget.resize(nextLight);
                lightSize = nextLight;
                lastLightKey = null;
            }
            surfs.write(records.subarray(0, Math.max(count, 1) * SURFACE_FLOATS));
            scene.set(values);

            if (backdrop) {
                const nextFloor = scaled(viewport, tier.floor);
                if (nextFloor[0] !== floorSize[0] || nextFloor[1] !== floorSize[1]) {
                    floorTarget.resize(nextFloor);
                    floorSize = nextFloor;
                }
                f.pass({ target: floorTarget, clear: [0, 0, 0, 1] }, backdrop.fx);
            }
            const floor = backdrop ? floorTarget : blank;
            if (floor !== floorBound) {
                shade.set({ floorTex: floor });
                floorBound = floor;
            }
            if (lightKey !== lastLightKey) {
                f.pass({ target: lightTarget, clear: [1, 1, 0, 1] }, light);
                lastLightKey = lightKey;
            }
            // output.dest: the offscreen stand-in used for headless capture (stage.js).
            f.pass({ target: output.dest || output, clear: [0, 0, 0, 1] }, shade);
        },

        floorSize() {
            return floorSize;
        },

        invalidateLight() {
            lastLightKey = null;
        }
    };
}
