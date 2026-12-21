// Bokeh: out-of-focus discs of light drifting slowly upward, in three
// depths. Discs near the cursor grow, brighten and drift aside.
import { lin, finish, centered, falloff } from "./common.wgsl";
import { hash3 } from "@vgpu/wgsl-std/hash";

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

fn accent(i: f32) -> vec3f {
  if (i < 1.0) { return lin(params.c1); }
  if (i < 2.0) { return lin(params.c2); }
  return lin(params.c3);
}

// One depth of discs on a jittered grid. `scale` is cells per unit (more
// cells means smaller, nearer-looking discs); `soft` is how blurred the
// edge is; `strength` how opaque the discs are.
fn layer(col: vec3f, p: vec2f, cursor: vec2f, scale: f32, seed: f32, drift: f32, soft: f32, strength: f32) -> vec3f {
  let t = params.time;
  let shift = vec2f(0.0, t * drift);
  let q = p * scale - shift;
  let cell = floor(q);
  var out = col;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let id = cell + vec2f(f32(i), f32(j));
      let h = hash3(vec3f(id, seed));
      if (h.z > 0.55) { continue; } // leave some cells empty
      let h2 = hash3(vec3f(id + 31.7, seed + 5.0));
      // Each disc bobs a little on its own.
      let wobble = 0.12 * vec2f(sin(t * 0.6 + h.x * 6.283), cos(t * 0.5 + h.y * 6.283));
      var center = id + 0.2 + 0.6 * h.xy + wobble;
      var radius = mix(0.22, 0.48, h2.x);

      // Where the disc sits on screen, to measure how close the cursor is.
      let screenCenter = (center + shift) / scale;
      let near = falloff(screenCenter, cursor, 0.7) * params.presence;
      // Capped so a disc never outgrows the 3x3 cells searched around a pixel.
      let shape = min(near, 1.2);
      let away = screenCenter - cursor;
      center += away / max(length(away), 1e-3) * shape * (0.25 + 0.35 * params.stir) * 0.45;
      radius *= 1.0 + 0.45 * shape;

      let d = length(q - center);
      let disc = 1.0 - smoothstep(radius * (1.0 - soft), radius, d);
      // Real bokeh has a slightly brighter rim.
      let rim = smoothstep(radius * 0.55, radius * 0.95, d) * disc * 0.35;
      let alpha = clamp((disc * mix(0.55, 0.9, h2.y) + rim) * strength * (1.0 + 1.2 * near), 0.0, 1.0);
      out = mix(out, accent(floor(h2.z * 3.0)), alpha);
    }
  }
  return out;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var p = centered(uv, params.resolution);
  p.y = -p.y; // uv is top-origin; make +y point up so discs rise
  var cursor = centered(params.pointer, params.resolution);
  cursor.y = -cursor.y;

  let k = clamp(params.intensity, 0.0, 1.0);
  // A faint wash toward the first accent gives the far layer depth.
  var col = mix(lin(params.c0), lin(params.c1), (0.5 - 0.25 * p.y) * 0.35 * k);
  col = layer(col, p, cursor, 1.3, 1.0, 0.05, 0.55, 0.32 * k);
  col = layer(col, p, cursor, 2.1, 2.0, 0.09, 0.4, 0.42 * k);
  col = layer(col, p, cursor, 3.4, 3.0, 0.14, 0.25, 0.5 * k);
  // A soft light where the cursor is, like a lamp just out of frame.
  col = mix(col, lin(params.c3), clamp(falloff(p, cursor, 0.35) * params.presence * (0.25 + 0.2 * params.stir) * k, 0.0, 0.8));
  return finish(col, uv, params.resolution);
}
