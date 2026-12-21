// Marble: domain-warped noise, like ink folded into water.
import { lin, finish, centered, falloff } from "./common.wgsl";
import { fbmSimplex3d } from "@vgpu/wgsl-std/noise/simplex";

struct Params {
  c0: vec4f, c1: vec4f, c2: vec4f, c3: vec4f,
  resolution: vec2f,
  time: f32,
  intensity: f32,
  pointer: vec2f,   // cursor in uv (0..1, top-left origin)
  presence: f32,    // 0..2: eases in while the cursor is over the page, times the Cursor setting
  stir: f32,        // 0..1: how fast the cursor has been moving lately
}
@group(0) @binding(0) var<uniform> params: Params;

fn fbm(p: vec2f, t: f32) -> f32 {
  return fbmSimplex3d(vec3f(p, t), 3, 2.0, 0.45);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = params.time * 0.04;
  let screen = centered(uv, params.resolution);
  let cursor = centered(params.pointer, params.resolution);
  // The cursor stirs the ink: a swirl that tightens the faster it moves.
  let near = falloff(screen, cursor, 0.6) * params.presence;
  let angle = near * (1.1 + 2.4 * params.stir);
  let d = screen - cursor;
  let swirled = cursor + vec2f(d.x * cos(angle) - d.y * sin(angle), d.x * sin(angle) + d.y * cos(angle));
  let p = swirled * 0.38;

  let q = vec2f(fbm(p, t), fbm(p + vec2f(5.2, 1.3), t));
  let r = vec2f(fbm(p + 2.2 * q + vec2f(1.7, 9.2), t * 1.3), fbm(p + 2.2 * q + vec2f(8.3, 2.8), t * 1.3));
  let f = fbm(p + 2.2 * r, t);

  let k = params.intensity;
  var col = lin(params.c0);
  col = mix(col, lin(params.c1), clamp(f * f * 3.0, 0.0, 1.0) * k);
  col = mix(col, lin(params.c2), clamp(length(q), 0.0, 1.0) * k * 0.8);
  col = mix(col, lin(params.c3), clamp(r.x * 1.6, 0.0, 1.0) * k * 0.7);
  return finish(col, uv, params.resolution);
}
