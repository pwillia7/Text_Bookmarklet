// Mesh gradient: four soft colour fields drifting around the screen.
import { lin, finish, centered, falloff } from "./common.wgsl";
import { simplex3d } from "@vgpu/wgsl-std/noise/simplex";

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

fn blob(p: vec2f, center: vec2f, radius: f32) -> f32 {
  let d = length(p - center) / radius;
  return exp(-d * d);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = params.time * 0.06;
  let screen = centered(uv, params.resolution);
  let cursor = centered(params.pointer, params.resolution);
  var p = screen;
  // The cursor bulges the paint like a lens; moving it fast bulges more.
  let near = falloff(p, cursor, 0.55) * params.presence;
  p -= (p - cursor) * min(near * (0.45 + 0.35 * params.stir), 0.85);
  // Gentle warp so the fields read as paint, not circles.
  p += 0.18 * vec2f(simplex3d(vec3f(p * 0.9, t)), simplex3d(vec3f(p * 0.9 + 7.3, t)));

  let a = vec2f(-0.9 + 0.5 * sin(t * 1.3), -0.5 + 0.4 * cos(t * 1.1));
  let b = vec2f(0.9 + 0.4 * cos(t * 0.9), -0.3 + 0.5 * sin(t * 1.7));
  let c = vec2f(0.2 + 0.7 * sin(t * 0.7 + 2.0), 0.7 + 0.3 * cos(t * 1.4));

  var col = lin(params.c0);
  col = mix(col, lin(params.c1), blob(p, a, 1.1) * params.intensity);
  col = mix(col, lin(params.c2), blob(p, b, 1.0) * params.intensity);
  col = mix(col, lin(params.c3), blob(p, c, 0.8) * params.intensity * 0.85);
  // A soft glow of the lightest accent follows the cursor.
  col = mix(col, lin(params.c3), clamp(blob(screen, cursor, 0.45) * params.presence * params.intensity * (0.4 + 0.3 * params.stir), 0.0, 0.9));
  return finish(col, uv, params.resolution);
}
