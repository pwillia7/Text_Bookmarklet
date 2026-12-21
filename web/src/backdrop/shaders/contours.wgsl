// Contours: a slowly shifting topographic map.
import { lin, finish, centered } from "./common.wgsl";
import { fbmSimplex3d } from "@vgpu/wgsl-std/noise/simplex";

struct Params {
  c0: vec4f, c1: vec4f, c2: vec4f, c3: vec4f,
  resolution: vec2f,
  time: f32,
  intensity: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = params.time * 0.03;
  let p = centered(uv, params.resolution) * 0.42;
  let h = fbmSimplex3d(vec3f(p, t), 3, 2.0, 0.45) * 0.5 + 0.5;

  let k = params.intensity;
  // Soft elevation tint between the two lighter accents.
  var col = mix(lin(params.c0), mix(lin(params.c1), lin(params.c2), h), 0.35 * k);

  // Anti-aliased iso-lines every 1/10 of the height range, every fifth line heavier.
  let bands = h * 10.0;
  let w = max(fwidth(bands), 1e-4);
  let line = 1.0 - smoothstep(0.0, 1.2 * w, abs(fract(bands - 0.5) - 0.5));
  let major = 1.0 - smoothstep(0.0, 2.0 * w, abs(fract(bands / 5.0 - 0.5) - 0.5) * 5.0);
  col = mix(col, lin(params.c3), clamp(line * 0.45 + major * 0.35, 0.0, 1.0) * k);
  return finish(col, uv, params.resolution);
}
