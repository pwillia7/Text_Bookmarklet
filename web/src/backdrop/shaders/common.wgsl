// Shared helpers for the background shaders. Modules imported by an entry
// shader may only export functions and structs (no bindings).
import { srgbToLinear3, linearToSrgb3 } from "@vgpu/wgsl-std/color";
import { hash2 } from "@vgpu/wgsl-std/hash";

// Mix in linear light so gradients between theme colors stay clean.
export fn lin(c: vec4f) -> vec3f {
  return srgbToLinear3(c.rgb);
}

// Back to sRGB plus a little blue-noise-ish dither so soft gradients don't band.
export fn finish(c: vec3f, uv: vec2f, res: vec2f) -> vec4f {
  let n = hash2(uv * res).x - 0.5;
  return vec4f(linearToSrgb3(max(c, vec3f(0.0))) + vec3f(n / 255.0), 1.0);
}

// How strongly a point feels the cursor: 1 at the cursor, fading with
// distance (in centered units).
export fn falloff(p: vec2f, cursor: vec2f, reach: f32) -> f32 {
  let d = p - cursor;
  return exp(-dot(d, d) / (reach * reach));
}

// Aspect-corrected coordinates centred on the screen, height spanning [-1, 1].
export fn centered(uv: vec2f, res: vec2f) -> vec2f {
  let aspect = res.x / max(res.y, 1.0);
  return vec2f((uv.x - 0.5) * 2.0 * aspect, (uv.y - 0.5) * 2.0);
}
