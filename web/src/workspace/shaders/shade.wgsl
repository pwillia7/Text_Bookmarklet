// Shade pass: lights the workspace into the canvas behind the HTML.
//
// Per pixel it finds which surface is on top (analytically, from the same
// records the light pass reads), builds its normal from the edge profile and
// a material micro-texture, and lights it with the one lighting model every
// material shares: a key lamp (colour temperature, soft falloff, the focus
// pool) plus a sky term, both dimmed by the light pass's shadows and
// occlusion. What differs per material is how a surface answers that light:
//   paper   wrapped diffuse and fibres, a faint sheen, light scattered onto the desk
//   glass   frosted transmission of what lies behind, refraction and highlights at the bevel
//   analog  graphite and brushed metal with anisotropic highlights, engraved lines, an LED
//   retro   moulded satin plastic with a stipple, raised keycaps
// Text is never drawn here: the DOM sits on top, transparent where this
// canvas paints its surface.

import {
  Surf, Scene, Shape, noShape, slabShape, sheetShape, underSheetShape, stripShape, keyShape,
  dividerShape, slotShape, lens,
} from "./geometry.wgsl";

import { srgbToLinear3, linearToSrgb3 } from "@vgpu/wgsl-std/color";
import { pcg2d } from "@vgpu/wgsl-std/hash";

// Kinds and materials (the same values as geometry.wgsl: module consts do not cross imports).
// Switch cases use the literal values, because the minifier does not rename case labels.
const KIND_SLAB: u32 = 0u;
const KIND_SHEET: u32 = 1u;
const KIND_STRIP: u32 = 2u;
const KIND_KEY: u32 = 3u;
const KIND_DIVIDER: u32 = 4u;
const KIND_SLOT: u32 = 5u;
const KIND_GHOST: u32 = 6u;
const MAT_PAPER: u32 = 0u;
const MAT_GLASS: u32 = 1u;
const MAT_ANALOG: u32 = 2u;
const MAT_RETRO: u32 = 3u;
const MAT_EINK: u32 = 4u;


@group(0) @binding(0) var<storage, read> surfs: array<Surf>;
@group(0) @binding(1) var<uniform> scene: Scene;
@group(0) @binding(2) var lightMap: texture_2d<f32>;
@group(0) @binding(3) var floorTex: texture_2d<f32>;
@group(0) @binding(4) var samp: sampler;

const NONE: u32 = 99u;

// ------------------------------------------------------------ noise

fn hash21(p: vec2f) -> f32 {
  let h = pcg2d(bitcast<vec2u>(vec2i(floor(p))));
  return f32(h.x & 0xffffu) / 65535.0;
}

// Value noise and its derivatives (x: value 0..1, yz: d/dp).
fn noised(x: vec2f) -> vec3f {
  let i = floor(x);
  let f = fract(x);
  let u = f * f * (3.0 - 2.0 * f);
  let du = 6.0 * f * (1.0 - f);
  let a = hash21(i);
  let b = hash21(i + vec2f(1.0, 0.0));
  let c = hash21(i + vec2f(0.0, 1.0));
  let d = hash21(i + vec2f(1.0, 1.0));
  let k = a - b - c + d;
  let v = a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y;
  let dv = du * (vec2f(b - a, c - a) + k * u.yx);
  return vec3f(v, dv);
}

fn vnoise(x: vec2f) -> f32 {
  return noised(x).x;
}

fn rot(p: vec2f, a: f32) -> vec2f {
  let c = cos(a);
  let s = sin(a);
  return vec2f(c * p.x - s * p.y, s * p.x + c * p.y);
}

// ------------------------------------------------------------ geometry

struct Top {
  base: Shape,        // the slab or sheet under the pixel (or the nearest one)
  baseKind: u32,      // KIND_SLAB, KIND_SHEET, or NONE for the desk
  baseId: u32,
  under: Shape,       // paper: the leaf under the nearest sheet
  sheetD: f32,        // distance to the nearest sheet (for light scattered onto the desk)
  relief: f32,        // height added by toolbars, keys, dividers and slots
  reliefSlope: vec2f,
  stripCov: f32,      // inside a toolbar band
  keyCov: f32,        // inside a key
  keyId: u32,
  wellCov: f32,       // inside a recessed divider channel
}

fn keep(s: Surf, p: vec2f, margin: f32) -> bool {
  let out = abs(p - s.rect.xy) - s.rect.zw - vec2f(margin);
  return max(out.x, out.y) <= 0.0;
}

// Polynomial smooth union with attribute blending, after the liquid-layout
// example: where two glass panes come within `k` of each other they draw
// together like liquid under surface tension.
struct Accum {
  d: f32,
  grad: vec2f,
  e: f32,
  bevel: f32,
  id: u32,
}

fn blend(acc: Accum, d: f32, grad: vec2f, e: f32, bevel: f32, id: u32, k: f32) -> Accum {
  let kk = max(k, 1e-3);
  let h = clamp(0.5 + 0.5 * (d - acc.d) / kk, 0.0, 1.0);
  var out: Accum;
  out.d = mix(d, acc.d, h) - kk * h * (1.0 - h);
  let g = mix(grad, acc.grad, h);
  out.grad = g / max(length(g), 1e-4);
  out.e = mix(e, acc.e, h);
  out.bevel = mix(bevel, acc.bevel, h);
  out.id = select(id, acc.id, h > 0.5);
  return out;
}

fn gather(p: vec2f, count: u32) -> Top {
  let mat = scene.material;
  var t: Top;
  t.base = noShape();
  t.baseKind = NONE;
  t.baseId = 0u;
  t.under = noShape();
  t.sheetD = 1e4;
  t.relief = 0.0;
  t.reliefSlope = vec2f(0.0);
  t.stripCov = 0.0;
  t.keyCov = 0.0;
  t.keyId = 0u;
  t.wellCov = 0.0;
  let dpr = scene.accent.w;

  var slab = noShape();
  var slabId = 0u;
  var sheet = noShape();
  var sheetId = 0u;
  var acc = Accum(1e4, vec2f(0.0, -1.0), 0.0, 1.0, 0u);
  // Surface tension between glass panes, strongest where the pointer holds the boundary.
  let toNeck = p - scene.neck.xy;
  let tension = 3.0 + scene.neck.z * exp(-dot(toNeck, toNeck) / max(scene.neck.w * scene.neck.w, 1.0));

  for (var i = 0u; i < count; i++) {
    let s = surfs[i];
    let kind = u32(s.shape.x);
    if (!keep(s, p, 40.0)) {
      continue;
    }
    switch kind {
      case 0u: /* KIND_SLAB */ {
        let sh = slabShape(s, p, mat);
        if (sh.d < slab.d) {
          slab = sh;
          slabId = i;
        }
      }
      case 1u: /* KIND_SHEET */ {
        let sh = sheetShape(s, p, mat);
        t.sheetD = min(t.sheetD, sh.d);
        if (mat == MAT_GLASS) {
          acc = blend(acc, sh.d, sh.grad, s.shape.z, s.shape.w, i, tension);
        } else if (sh.d < 0.5 || (sheet.d >= 0.5 && sh.d < sheet.d)) {
          // The last sheet covering the pixel is on top: animating sheets are packed last.
          sheet = sh;
          sheetId = i;
        }
        if (mat == MAT_PAPER) {
          let u = underSheetShape(s, p);
          if (u.d < t.under.d) {
            t.under = u;
          }
        }
      }
      case 2u: /* KIND_STRIP */ {
        let sh = stripShape(s, p, mat);
        t.relief += sh.h;
        t.reliefSlope += sh.slope;
        t.stripCov = max(t.stripCov, clamp(0.5 - sh.d * dpr, 0.0, 1.0));
      }
      case 3u: /* KIND_KEY */ {
        let sh = keyShape(s, p, mat);
        let cov = clamp(0.5 - sh.d * dpr, 0.0, 1.0);
        if (cov > 0.0) {
          t.relief += sh.h;
          t.reliefSlope += sh.slope;
          if (cov >= t.keyCov) {
            t.keyCov = cov;
            t.keyId = i;
          }
        }
      }
      case 4u: /* KIND_DIVIDER */ {
        let sh = dividerShape(s, p, mat);
        t.relief += sh.h;
        t.reliefSlope += sh.slope;
        t.wellCov = max(t.wellCov, clamp(0.5 - sh.d * dpr, 0.0, 1.0) * select(0.0, 1.0, mat == MAT_ANALOG || mat == MAT_RETRO));
      }
      case 5u: /* KIND_SLOT */ {
        let sh = slotShape(s, p, mat);
        t.relief += sh.h;
        t.reliefSlope += sh.slope;
      }
      default: {}
    }
  }

  if (mat == MAT_GLASS && acc.d < 1e3) {
    let prof = lens(-acc.d, acc.bevel);
    sheet = Shape(acc.d, acc.grad, acc.e * prof.x, -acc.grad * acc.e * prof.y);
    sheetId = acc.id;
  }
  // The slab and the sheets never share pixels at rest; while a sheet flies
  // over the list the higher one wins.
  if (sheet.d < 0.5 && (slab.d >= 0.5 || sheet.h >= slab.h)) {
    t.base = sheet;
    t.baseKind = KIND_SHEET;
    t.baseId = sheetId;
  } else if (slab.d < 1e3 && slab.d <= sheet.d) {
    t.base = slab;
    t.baseKind = KIND_SLAB;
    t.baseId = slabId;
  } else if (sheet.d < 1e3) {
    t.base = sheet;
    t.baseKind = KIND_SHEET;
    t.baseId = sheetId;
  }
  return t;
}

// ------------------------------------------------------------ lighting

struct Light {
  key: vec3f,    // key radiance reaching the point (before the cosine)
  l: vec3f,      // unit direction to the lamp
  amb: f32,      // sky gain
}

fn lightAt(p: vec2f, h: f32, vis: f32, ao: f32) -> Light {
  let toLamp = scene.lamp.xyz - vec3f(p, h);
  let dist = length(toLamp);
  let falloff = 1.0 / (1.0 + (dist * dist) / (2400.0 * 2400.0));
  // The focus pool: inside it the lamp and sky are untouched; outside they
  // fall to the floors in scene.focus, scaled by how far focus has eased in.
  let rel = (p - scene.pool.xy) / max(scene.pool.zw, vec2f(1.0));
  let past = (length(rel) - 1.0) * min(scene.pool.z, scene.pool.w);
  let inPool = 1.0 - smoothstep(0.0, max(scene.focus.y, 1.0), past);
  let keyMul = mix(1.0, mix(scene.focus.z, 1.0, inPool), scene.focus.x);
  let ambMul = mix(1.0, mix(scene.focus.w, 1.0, inPool), scene.focus.x);
  var out: Light;
  out.key = scene.lampColor.rgb * falloff * vis * keyMul;
  out.l = toLamp / max(dist, 1e-3);
  out.amb = scene.lampColor.w * ao * ambMul;
  return out;
}

fn diffuse(albedo: vec3f, n: vec3f, li: Light, wrap: f32) -> vec3f {
  let ndl = max((dot(n, li.l) + wrap) / (1.0 + wrap), 0.0);
  return albedo * (li.key * ndl + vec3f(li.amb * (0.62 + 0.38 * n.z)));
}

fn blinn(n: vec3f, li: Light, shininess: f32) -> vec3f {
  let hv = normalize(li.l + vec3f(0.0, 0.0, 1.0));
  let ndh = max(dot(n, hv), 0.0);
  return li.key * pow(ndh, shininess) * (shininess + 8.0) / 25.0;
}

// Ward-style anisotropic highlight for metal brushed along x.
fn brushed(n: vec3f, li: Light, ax: f32, ay: f32) -> vec3f {
  let hv = normalize(li.l + vec3f(0.0, 0.0, 1.0));
  let hz = max(dot(n, hv), 1e-3);
  let tx = hv.x - n.x * hz;
  let ty = hv.y - n.y * hz;
  let e = (tx * tx) / (ax * ax) + (ty * ty) / (ay * ay);
  return li.key * exp(-e / (hz * hz)) * 0.32;
}

fn normalFrom(slope: vec2f) -> vec3f {
  return normalize(vec3f(-slope.x, -slope.y, 1.0));
}

// ------------------------------------------------------------ the desk

fn floorSample(uv: vec2f) -> vec3f {
  return srgbToLinear3(textureSampleLevel(floorTex, samp, clamp(uv, vec2f(0.0), vec2f(1.0)), 0.0).rgb);
}

fn deskAlbedo(p: vec2f) -> vec3f {
  if (scene.desk.w > 0.5) {
    let f = floorSample(p / scene.size);
    if (scene.material == MAT_EINK) {
      return einkDither(f, p);
    }
    return f;
  }
  let base = scene.desk.rgb;
  switch scene.material {
    case 0u: /* MAT_PAPER */ {
      // A felt blotter: faint threads both ways, a slow tonal drift.
      let threads = vnoise(p * vec2f(0.9, 0.11)) + vnoise(p * vec2f(0.11, 0.9));
      let drift = vnoise(p * 0.0035);
      return base * (1.0 + 0.026 * (threads - 1.0) + 0.03 * (drift - 0.5));
    }
    case 1u: /* MAT_GLASS */ {
      // A quiet studio sweep with two soft pools of the theme's accent, so
      // there is something behind the glass for it to bend.
      let uv = p / scene.size;
      let a = vnoise(p * 0.0016 + vec2f(3.1, 7.7));
      let b = vnoise(p * 0.0022 + vec2f(11.0, 1.3));
      let sweep = mix(1.04, 0.9, uv.y);
      // Warm and cool pools of light on the sweep; the theme's accent joins
      // in only when it is a colour rather than near-black or grey.
      let acc = scene.accent.rgb;
      let sat = max(acc.r, max(acc.g, acc.b)) - min(acc.r, min(acc.g, acc.b));
      let warm = mix(base * vec3f(1.16, 1.0, 0.8), acc * 1.4, clamp(sat * 2.5, 0.0, 0.8));
      let cool = base * vec3f(0.82, 0.96, 1.16);
      var c = base * sweep;
      c = mix(c, warm, smoothstep(0.45, 0.95, a) * 0.55);
      c = mix(c, cool, smoothstep(0.5, 1.0, b) * 0.45);
      return c;
    }
    case 2u: /* MAT_ANALOG */ {
      let speck = hash21(p * 1.0) - 0.5;
      let mottle = vnoise(p * 0.02) - 0.5;
      return base * (1.0 + 0.12 * speck + 0.08 * mottle);
    }
    case 4u: /* MAT_EINK */ {
      return base * (1.0 + 0.03 * (hash21(floor(p * 0.75)) - 0.5));
    }
    default: {
      let n = vnoise(p * 0.75) - 0.5;
      return base * (1.0 + 0.04 * n);
    }
  }
}

// A background as an e-ink panel shows it: grey levels between ink and
// paper, ordered (Bayer 4x4) dithering, desaturated to a faint colour.
fn einkDither(c: vec3f, p: vec2f) -> vec3f {
  let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  let ip = vec2u(vec2i(floor(p)) & vec2i(3));
  var bayer = array<f32, 16>(0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  let th = (bayer[ip.y * 4u + ip.x] + 0.5) / 16.0 - 0.5;
  let levels = 5.0;
  // Keep it light: a panel shows backgrounds as a pale print, not a photo.
  let v = clamp(0.55 + 0.45 * pow(l, 0.6), 0.0, 1.0);
  let q = clamp(floor(v * (levels - 1.0) + 0.5 + th) / (levels - 1.0), 0.0, 1.0);
  let grey = mix(scene.ink.rgb, scene.desk.rgb, q);
  return mix(grey, grey * (c / max(l, 0.02)), 0.12);
}

fn deskBump(p: vec2f) -> vec2f {
  if (scene.desk.w > 0.5) {
    return vec2f(0.0);
  }
  if (scene.material == MAT_RETRO) {
    return noised(p * 0.75).yz * 0.75 * 0.16;
  }
  if (scene.material == MAT_ANALOG) {
    return noised(p * 1.1).yz * 1.1 * 0.05;
  }
  return vec2f(0.0);
}

fn lightMapAt(p: vec2f) -> vec4f {
  return textureSampleLevel(lightMap, samp, p / scene.size, 0.0);
}

fn shadeDesk(p: vec2f, t: Top) -> vec3f {
  let lm = lightMapAt(p);
  let n = normalFrom(deskBump(p) + t.reliefSlope * select(0.0, 1.0, t.base.d > 0.0));
  let li = lightAt(p, 0.0, lm.r, lm.g);
  // A recessed channel between panes is darker than the desk around it.
  let albedo = deskAlbedo(p) * (1.0 - 0.22 * t.wellCov);
  var c = diffuse(albedo, n, li, 0.0);
  // Glass focuses some of the lamp onto the desk at the edge of its shadow.
  c += scene.lampColor.rgb * lm.b * 0.18 * scene.paper.rgb;
  if (scene.material == MAT_PAPER && scene.desk.w < 0.5) {
    // Light scattered off a lit sheet brightens the desk right beside it.
    let near = exp(-max(t.sheetD, 0.0) / 26.0) * select(0.0, 1.0, t.sheetD > 0.0);
    c += scene.paper.rgb * li.key * 0.05 * near;
  }
  return c;
}

// ------------------------------------------------------------ materials

fn sheetAlbedo(s: Surf, kind: u32) -> vec3f {
  if (kind == KIND_SLAB) {
    return scene.shelf.rgb;
  }
  return select(scene.paper.rgb, s.tint.rgb, s.tint.w > 0.5);
}

fn shadePaper(p: vec2f, t: Top, s: Surf, h: f32, slopeIn: vec2f, lm: vec4f) -> vec3f {
  let local = p - s.rect.xy + vec2f(f32(t.baseId) * 137.0, 0.0);
  var albedo = sheetAlbedo(s, t.baseKind);
  // Fibres: two elongated noises at different angles, and the paper's tooth.
  let f1 = vnoise(rot(local, 0.35) * vec2f(0.32, 0.085));
  let f2 = vnoise(rot(local, -1.1) * vec2f(0.09, 0.3));
  let cloud = vnoise(local * 0.018);
  let tooth = noised(local * 0.8);
  let dark = scene.shelf.w;
  let amp = mix(0.035, 0.12, dark);
  albedo *= 1.0 + amp * ((f1 + f2) * 0.5 - 0.5) + 0.025 * (cloud - 0.5) + 0.02 * (tooth.x - 0.5);
  // A sheet is a fraction of a millimetre thick: its edge is a faint rim
  // catching or missing the lamp, never a bevel. Cap the tilt at ~30 degrees.
  let m = length(slopeIn);
  let slope = slopeIn * min(1.0, 0.55 / max(m, 1e-4)) + tooth.yz * 0.8 * 0.045;
  let n = normalFrom(slope);
  let li = lightAt(p, h, lm.r, lm.g);
  var c = diffuse(albedo, n, li, 0.32);
  c += blinn(n, li, 10.0) * 0.012;
  return c;
}

fn shadeEink(p: vec2f, t: Top, s: Surf, h: f32, lm: vec4f) -> vec3f {
  var albedo = sheetAlbedo(s, t.baseKind);
  // Colour e-paper: page colours keep only a little of their saturation.
  let l = dot(albedo, vec3f(0.2126, 0.7152, 0.0722));
  albedo = mix(vec3f(l), albedo, 0.3);
  // Microcapsule grain, a little over a pixel across.
  albedo *= 1.0 + 0.028 * (hash21(floor(p * 0.75) + vec2f(17.0, 3.0)) - 0.5);
  // A flat, matte panel under an even front light: no highlights, and the
  // shadow map only darkens a hairline where surfaces meet.
  let li = lightAt(p, h, mix(1.0, lm.r, 0.4), mix(1.0, lm.g, 0.5));
  return diffuse(albedo, vec3f(0.0, 0.0, 1.0), li, 0.6);
}

// The e-ink refresh: the region goes to ink, then to white, then shows the
// new content. Drawn under the text, so the text vanishes into the dark
// phase like a real panel's.
fn einkRefresh(c: vec3f, p: vec2f) -> vec3f {
  let k = scene.quality.w;
  if (scene.material != MAT_EINK || k <= 0.0 || k >= 1.0) {
    return c;
  }
  let q = abs(p - scene.flash.xy) - scene.flash.zw;
  if (max(q.x, q.y) > 0.0) {
    return c;
  }
  let dark = smoothstep(0.0, 0.06, k) * (1.0 - smoothstep(0.3, 0.38, k));
  let bright = smoothstep(0.3, 0.38, k) * (1.0 - smoothstep(0.6, 1.0, k));
  var out = mix(c, scene.paper.rgb * 1.04, bright);
  out = mix(out, scene.ink.rgb, dark * 0.9);
  return out;
}

fn backdropBehind(p: vec2f) -> vec3f {
  // What a glass surface shows of the desk behind it: lit, shadowed, focused.
  var t: Top;
  t.base = noShape();
  t.sheetD = 1e4;
  t.reliefSlope = vec2f(0.0);
  return shadeDesk(p, t);
}

fn shadeGlass(p: vec2f, t: Top, s: Surf, h: f32, slope: vec2f, lm: vec4f, inside: f32) -> vec3f {
  let n = normalFrom(slope);
  let li = lightAt(p, h, 1.0, lm.g);
  // Refraction: the bevel bends what lies behind toward the rim.
  let bend = -n.xy / max(n.z, 0.25) * scene.quality.y;
  var behind = vec3f(0.0);
  if (scene.quality.x > 0.5) {
    let r = 7.0;
    behind = 0.25 * (
      backdropBehind(p + bend + vec2f(-r, -r * 0.4)) +
      backdropBehind(p + bend + vec2f(r, -r * 0.4)) +
      backdropBehind(p + bend + vec2f(-r * 0.4, r)) +
      backdropBehind(p + bend + vec2f(r * 0.4, r)));
  } else {
    behind = backdropBehind(p + bend);
  }
  var tint = select(vec3f(1.0), s.tint.rgb / max(max(s.tint.r, max(s.tint.g, s.tint.b)), 0.05), s.tint.w > 0.5);
  if (t.baseKind == KIND_SLAB) {
    tint = mix(vec3f(1.0), scene.shelf.rgb / max(max(scene.shelf.r, max(scene.shelf.g, scene.shelf.b)), 0.05), 0.5);
  }
  // Frosted body: the glass scatters the room's light, more as frost rises.
  let lit = li.key * max(dot(n, li.l), 0.0) * 0.55 + vec3f(li.amb * 0.75);
  let body = select(scene.paper.rgb, s.tint.rgb, s.tint.w > 0.5) * lit;
  let frost = scene.quality.z;
  var c = mix(behind * tint * 0.96, body, frost);
  // The room reflected at grazing angles on the bevel: a cool window above,
  // the darker desk below.
  let fres = pow(clamp(1.0 - n.z, 0.0, 1.0), 2.2);
  let env = mix(vec3f(1.0, 1.0, 1.02) * (0.35 + 0.65 * li.amb), scene.desk.rgb * 0.6, clamp(0.5 + 0.5 * n.y, 0.0, 1.0));
  c = mix(c, env, clamp(fres * 1.4, 0.0, 0.55));
  // The lamp's highlight on the polished bevel, and a faint broad sheen.
  c += blinn(n, li, 260.0) * 0.5 * lm.r;
  c += blinn(n, li, 18.0) * 0.012;
  // A hairline where the rim catches the lamp.
  let edge = exp(-pow((inside - 0.7) / 0.6, 2.0));
  let facing = pow(max(dot(-t.base.grad, normalize(scene.lamp.xy - p)), 0.0), 3.0);
  c += li.key * edge * (0.05 + 0.32 * facing);
  return c;
}

fn shadeAnalog(p: vec2f, t: Top, s: Surf, h: f32, slope: vec2f, lm: vec4f) -> vec3f {
  let local = p - s.rect.xy;
  let li = lightAt(p, h, lm.r, lm.g);
  let metal = t.baseKind == KIND_SLAB || t.stripCov > 0.5 || t.keyCov > 0.5;
  var c = vec3f(0.0);
  if (metal) {
    // Brushed aluminium, grained along x.
    let streak = vnoise(vec2f(local.x * 0.012, local.y * 1.7)) * 0.6 + vnoise(vec2f(local.x * 0.05, local.y * 6.0)) * 0.4;
    var albedo = scene.shelf.rgb * (0.93 + 0.14 * streak);
    var nslope = slope;
    if (t.keyCov > 0.5) {
      // The floor of a recessed well is darker than the face around it.
      albedo *= 0.72;
    }
    let n = normalFrom(nslope + vec2f(0.0, (streak - 0.5) * 0.05));
    c = diffuse(albedo, n, li, 0.0);
    // A soft anisotropic sheen, broken up by the grain: satin, not chrome.
    c += brushed(n, li, 0.16, 0.6) * (0.25 + 0.35 * streak) * lm.r;
  } else {
    // Graphite plate: fine anodised grain, a satin sheen.
    let grain = hash21(p * 1.0) - 0.5;
    var albedo = sheetAlbedo(s, t.baseKind) * (1.0 + 0.1 * grain);
    let n = normalFrom(slope + vec2f(grain * 0.03, 0.0));
    c = diffuse(albedo, n, li, 0.0);
    c += blinn(n, li, 34.0) * 0.045 * lm.r;
  }
  // Engraved lines catch the lamp on their far wall.
  let n = normalFrom(slope);
  c += li.key * pow(max(dot(n.xy, -normalize(scene.lamp.xy - p)), 0.0), 2.0) * 0.08;
  if (t.baseKind == KIND_SHEET) {
    // A small indicator lamp in the corner of the active plate.
    let led = length(local - vec2f(-s.rect.z + 15.0, -s.rect.w + 15.0));
    let on = s.state.w;
    c += scene.accent.rgb * on * (smoothstep(2.6, 1.6, led) * 1.6 + 0.3 * exp(-led / 5.0));
    c += vec3f(0.06) * smoothstep(3.6, 2.6, led) * (1.0 - smoothstep(2.6, 1.6, led)) * (1.0 - on);
  }
  return c;
}

fn shadeRetro(p: vec2f, t: Top, s: Surf, h: f32, slopeIn: vec2f, lm: vec4f) -> vec3f {
  let local = p - s.rect.xy;
  var albedo = sheetAlbedo(s, t.baseKind);
  if (t.keyCov > 0.0) {
    let key = surfs[t.keyId];
    let cap = mix(scene.shelf.rgb * 1.08, scene.accent.rgb, key.extra.x);
    albedo = mix(albedo, cap, t.keyCov);
  }
  if (t.wellCov > 0.5) {
    albedo *= 0.86;
  }
  // Moulded stipple on the case; the label insert is smoother.
  let rough = select(0.16, 0.06, t.baseKind == KIND_SHEET && t.keyCov < 0.5);
  let st = noised(p * 0.75);
  albedo *= 1.0 + 0.03 * (st.x - 0.5);
  let n = normalFrom(slopeIn + st.yz * 0.75 * rough);
  let li = lightAt(p, h, lm.r, lm.g);
  var c = diffuse(albedo, n, li, 0.12);
  c += blinn(n, li, 26.0) * 0.06 * lm.r;
  return c;
}

// ------------------------------------------------------------ output

fn tone(x: vec3f) -> vec3f {
  // Linear up to 0.8, then a soft shoulder: theme colours stay faithful,
  // highlights roll off instead of clipping.
  let over = max(x - vec3f(0.8), vec3f(0.0));
  return min(x, vec3f(0.8)) + 0.2 * (vec3f(1.0) - exp(-over / 0.2));
}

@fragment fn fs_main(@location(0) uv: vec2f, @builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = uv * scene.size;
  let count = min(scene.count, arrayLength(&surfs));
  let t = gather(p, count);
  let dpr = scene.accent.w;
  let mat = scene.material;

  var color = vec3f(0.0);
  var cov = 0.0;
  var s = surfs[0];
  if (t.baseKind != NONE) {
    s = surfs[t.baseId];
    cov = clamp(0.5 - t.base.d * dpr, 0.0, 1.0);
    if (t.baseKind == KIND_SHEET) {
      cov *= s.extra.w;
    }
  }

  if (cov < 1.0) {
    color = shadeDesk(p, t);
    if (mat == MAT_PAPER && t.under.d < 0.5) {
      // The leaf underneath shows as a sliver along the sheet's lower edges.
      let ucov = clamp(0.5 - t.under.d * dpr, 0.0, 1.0);
      let lm = lightMapAt(p);
      let li = lightAt(p, 2.0, lm.r, lm.g);
      let leaf = diffuse(scene.paper.rgb * 0.965, normalFrom(t.under.slope), li, 0.3);
      color = mix(color, leaf, ucov);
    }
  }

  if (cov > 0.0) {
    let lm = lightMapAt(p);
    let h = t.base.h + t.relief;
    let slope = t.base.slope + t.reliefSlope;
    var c = vec3f(0.0);
    switch mat {
      case 0u: /* MAT_PAPER */ { c = shadePaper(p, t, s, h, slope, lm); }
      case 1u: /* MAT_GLASS */ { c = shadeGlass(p, t, s, h, slope, lm, -t.base.d); }
      case 2u: /* MAT_ANALOG */ { c = shadeAnalog(p, t, s, h, slope, lm); }
      case 4u: /* MAT_EINK */ { c = shadeEink(p, t, s, h, lm); }
      default: { c = shadeRetro(p, t, s, h, slope, lm); }
    }
    if (scene.desk.w > 0.5 && mat != MAT_GLASS && mat != MAT_EINK) {
      // Over a moving background, a sheet can let some of it through.
      let behind = backdropBehind(p);
      c = mix(behind, c, scene.paper.w);
    }
    color = mix(color, c, cov);
  }

  color = einkRefresh(color, p);
  var out = linearToSrgb3(tone(max(color, vec3f(0.0))));
  let noise = pcg2d(bitcast<vec2u>(vec2i(position.xy)));
  out += ((f32(noise.x & 0xffffu) + f32(noise.y & 0xffffu)) / 65535.0 - 1.0) / 255.0;
  return vec4f(out, 1.0);
}
