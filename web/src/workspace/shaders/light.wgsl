// Light pass: how much of the key light and the sky reach each point of
// the workspace. Runs at a fraction of CSS resolution (the result is soft)
// and only when the layout or the light changes, not every frame.
//
// Shadows are analytic. Every occluder is a flat slab at a known height, so
// the shadow it casts on a point is decided by where the ray from that point
// toward the lamp crosses the occluder's plane: inside its outline is umbra,
// near the outline is penumbra, whose width grows with the gap between the
// occluder and the receiver and with the lamp's size. No ray march, no
// noise, no temporal accumulation.
//
// Output: r = key light visibility, g = ambient occlusion, b = caustic
// (light a glass edge focuses onto the desk), a = 1.

import {
  Surf, Scene, Shape, sdgRound, slabShape, sheetShape, keyShape,
} from "./geometry.wgsl";

// Kinds and materials (the same values as geometry.wgsl: module consts do not cross imports).
const KIND_SLAB: u32 = 0u;
const KIND_SHEET: u32 = 1u;
const KIND_STRIP: u32 = 2u;
const KIND_KEY: u32 = 3u;
const KIND_DIVIDER: u32 = 4u;
const KIND_SLOT: u32 = 5u;
const KIND_GHOST: u32 = 6u;
const MAT_PAPER: u32 = 0u;
const MAT_GLASS: u32 = 1u;
const MAT_METAL: u32 = 2u;
const MAT_PLASTIC: u32 = 3u;


@group(0) @binding(0) var<storage, read> surfs: array<Surf>;
@group(0) @binding(1) var<uniform> scene: Scene;

// Height of the top surface under p, and the elevation of what it rests on.
struct Receiver {
  h: f32,
  on: i32,   // index of the slab or sheet under p, -1 for the desk
}

fn outline(s: Surf, p: vec2f, kind: u32) -> f32 {
  if (kind == KIND_SHEET) {
    return sheetShape(s, p, scene.material).d;
  }
  return sdgRound(p - s.rect.xy, s.rect.zw, s.shape.y).x;
}

fn receiver(p: vec2f, count: u32) -> Receiver {
  var r = Receiver(0.0, -1);
  var covered = false;
  var relief = 0.0;
  for (var i = 0u; i < count; i++) {
    let s = surfs[i];
    let kind = u32(s.shape.x);
    let out = abs(p - s.rect.xy) - s.rect.zw - vec2f(24.0);
    if (max(out.x, out.y) > 0.0) {
      continue;
    }
    if (kind == KIND_SLAB || kind == KIND_SHEET) {
      var sh: Shape;
      if (kind == KIND_SLAB) {
        sh = slabShape(s, p, scene.material);
      } else {
        sh = sheetShape(s, p, scene.material);
      }
      if (sh.d < 0.0 && (!covered || sh.h > r.h)) {
        r.h = sh.h;
        r.on = i32(i);
        covered = true;
      }
    } else if (kind == KIND_KEY) {
      let sh = keyShape(s, p, scene.material);
      if (sh.d < 0.0) {
        relief += sh.h;
      }
    }
  }
  r.h += relief;
  return r;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = uv * scene.size;
  let count = min(scene.count, arrayLength(&surfs));
  let rcv = receiver(p, count);
  let h = rcv.h;
  let toLamp = scene.lamp.xyz - vec3f(p, h);
  let lampDist = length(toLamp);
  let glass = scene.material == MAT_GLASS;

  var vis = 1.0;
  var ao = 1.0;
  var caustic = 0.0;

  for (var i = 0u; i < count; i++) {
    let s = surfs[i];
    let kind = u32(s.shape.x);
    if (kind != KIND_SLAB && kind != KIND_SHEET && kind != KIND_KEY && kind != KIND_GHOST) {
      continue;
    }
    let base = select(0.0, s.extra.w, kind == KIND_KEY);
    let top = base + s.shape.z;
    let here = outline(s, p, kind);

    if (s.shape.z >= 0.0) {
      // A raised occluder. Skip it for points on itself.
      let gap = top - h;
      if (gap < 0.3 || (here < 0.0 && i32(i) == rcv.on)) {
        continue;
      }
      if (kind == KIND_KEY && here < 0.0) {
        continue;
      }
      // Cheap reject: the shadow cannot reach further than the gap allows.
      let reach = gap * length(toLamp.xy) / max(toLamp.z, 1.0) + gap * 2.0 + 24.0;
      let out = abs(p - s.rect.xy) - s.rect.zw - vec2f(reach);
      if (max(out.x, out.y) > 0.0) {
        continue;
      }
      let q = p + toLamp.xy * (gap / max(toLamp.z, 1.0));
      let atQ = outline(s, q, kind);
      let penumbra = 0.6 + gap * scene.lamp.w / max(lampDist, 1.0) + gap * 0.1;
      let lit = smoothstep(-penumbra, penumbra, atQ);
      // Glass lets most light through; thin paper a little.
      var opacity = 1.0;
      if (kind == KIND_SHEET || kind == KIND_SLAB || kind == KIND_GHOST) {
        if (glass) {
          opacity = 0.34;
        } else if (scene.material == MAT_PAPER) {
          opacity = 0.9;
        }
      }
      let fade = select(1.0, s.extra.w, kind == KIND_SHEET);
      vis *= 1.0 - opacity * fade * (1.0 - lit);
      if (glass && kind != KIND_KEY) {
        // The rounded rim focuses light into a bright band just inside the shadow's edge.
        let band = (atQ + s.shape.w * 0.55) / max(s.shape.w * 0.35, 1.0);
        caustic += exp(-band * band) * 0.55 * smoothstep(1.0, 8.0, gap) * fade;
      }
      // Contact darkening where the occluder meets the surface below it.
      if (here > -0.5) {
        let outside = max(here, 0.0);
        // Glass passes most of the light: only a faint contact shadow, no dark outline.
        let strength = min(gap / 6.0, 1.0) * fade * select(1.0, 0.3, glass && kind != KIND_KEY);
        ao *= 1.0 - 0.32 * strength * exp(-outside / (gap * 0.6 + 1.5));
        ao *= 1.0 - 0.1 * strength * exp(-outside / (gap * 3.0 + 10.0));
      }
    } else if (here < 0.0) {
      // A recess: its rim shades the floor of the recess on the lamp's side.
      let gap = -s.shape.z;
      let q = p + toLamp.xy * (gap / max(toLamp.z, 1.0));
      let atQ = outline(s, q, kind);
      let penumbra = 0.5 + gap * 0.25;
      vis *= (1.0 - smoothstep(-penumbra, penumbra, atQ)) * 0.85 + 0.15;
      ao *= 1.0 - 0.28 * exp(here / (gap + 1.5));
    }
  }
  return vec4f(clamp(vis, 0.0, 1.0), clamp(ao, 0.0, 1.0), clamp(caustic, 0.0, 1.0), 1.0);
}
