// Aurora: luminous curtains that ripple across the upper half of the screen.
import { lin, finish, centered, falloff } from "./common.wgsl";
import { simplex3d, fbmSimplex3d } from "@vgpu/wgsl-std/noise/simplex";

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

fn curtain(p: vec2f, offset: f32, height: f32, t: f32, cursor: vec2f) -> f32 {
  // Near the cursor's column the curtain bends toward it and ripples harder.
  let column = exp(-(p.x - cursor.x) * (p.x - cursor.x) * 3.0) * params.presence;
  let ripple = 0.35 + 0.3 * params.stir * column;
  let wave = ripple * fbmSimplex3d(vec3f(p.x * 0.6 + offset, offset, t * 0.5), 3, 2.0, 0.5);
  let base = mix(height, cursor.y, min(column * 0.45, 0.85));
  let y = p.y - (base + wave);
  // Sharp lower edge, long fade upward, like real aurora.
  let body = select(exp(-y * y * 60.0), exp(-y * 2.2), y > 0.0);
  let rays = 0.75 + 0.25 * simplex3d(vec3f(p.x * 3.0 + offset * 3.0, t * 0.8, offset));
  let glow = 1.0 + (0.7 + 0.5 * params.stir) * falloff(p, cursor, 0.5) * params.presence;
  return body * rays * glow;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = params.time * 0.12;
  var p = centered(uv, params.resolution);
  p.y = -p.y; // uv is top-origin; make +y point up
  var cursor = centered(params.pointer, params.resolution);
  cursor.y = -cursor.y;

  let k = clamp(params.intensity, 0.0, 1.0);
  var col = lin(params.c0);
  col = mix(col, lin(params.c1), clamp(curtain(p, 0.0, -0.15, t, cursor) * k, 0.0, 1.0));
  col = mix(col, lin(params.c2), clamp(curtain(p, 3.7, 0.15, t * 1.1, cursor) * k * 0.85, 0.0, 1.0));
  col = mix(col, lin(params.c3), clamp(curtain(p, 9.1, 0.45, t * 0.9, cursor) * k * 0.7, 0.0, 1.0));
  return finish(col, uv, params.resolution);
}
