// Shared geometry for the material workspace.
//
// Every GPU-painted part of the interface is one record in a storage buffer
// (see surfaces.js, which packs the same layout). Each record is a rounded
// rectangle in viewport CSS pixels with an elevation above the desk; its
// kind and the workspace material decide the profile of its edge. Both the
// light pass and the shade pass evaluate these shapes analytically per
// pixel, so edges stay crisp at any resolution and nothing is rasterised
// into an intermediate height texture.
//
// Modules imported by an entry shader may only export functions and structs.

const KIND_SLAB: u32 = 0u;     // the notes list: a slab flush with the left edge
const KIND_SHEET: u32 = 1u;    // a note or schedule pane
const KIND_STRIP: u32 = 2u;    // a toolbar band (pane title, list footer)
const KIND_KEY: u32 = 3u;      // a button
const KIND_DIVIDER: u32 = 4u;  // the boundary between two panes
const KIND_SLOT: u32 = 5u;     // where a dragged note will land
const KIND_GHOST: u32 = 6u;    // a note being dragged: casts a shadow only

const MAT_PAPER: u32 = 0u;
const MAT_GLASS: u32 = 1u;
const MAT_ANALOG: u32 = 2u;
const MAT_RETRO: u32 = 3u;
const MAT_EINK: u32 = 4u;

export struct Surf {
  rect: vec4f,   // centre.xy, half size.xy (viewport CSS px)
  shape: vec4f,  // kind, corner radius, elevation (CSS px, negative = recess), bevel width
  state: vec4f,  // hover, press, lift (0..1 drag/motion), active (0..1)
  extra: vec4f,  // sheet: curl, bow left, bow right, fade
                 // divider: grip y (local), drag 0..1, -, -
                 // key: accent tint 0..1, -, -, height of what it sits on
                 // slot: open 0..1, -, -, -
  tint: vec4f,   // linear page colour, w = 1 when the note has one
}

export struct Scene {
  size: vec2f,        // viewport CSS px
  count: u32,
  material: u32,
  lamp: vec4f,        // xyz: key light position (CSS px, z above the desk), w: lamp radius
  lampColor: vec4f,   // rgb: key light colour times its gain, w: ambient gain
  pool: vec4f,        // focus pool: centre xy, radius xy
  focus: vec4f,       // x: focus amount 0..1, y: pool softness px, z: key outside the pool, w: ambient outside
  desk: vec4f,        // linear desk albedo, w: 1 when the floor texture holds a background
  paper: vec4f,       // linear sheet albedo, w: sheet opacity over a background
  shelf: vec4f,       // linear notes-list albedo, w: 1 for a dark scheme
  accent: vec4f,      // linear accent, w: device px per CSS px in the shade pass
  ink: vec4f,         // linear ink, w: unused
  neck: vec4f,        // glass surface tension: centre xy, strength (px), reach (px)
  quality: vec4f,     // x: 1 high / 0 low, y: refraction px, z: frost 0..1, w: e-ink refresh progress (0 or 1 = none)
  flash: vec4f,       // e-ink refresh region: centre xy, half-size xy (CSS px)
}

// A shape sampled at one point.
export struct Shape {
  d: f32,        // signed distance to the outline, CSS px (negative inside)
  grad: vec2f,   // unit outward gradient of d
  h: f32,        // height above whatever the shape sits on, CSS px
  slope: vec2f,  // dh/dp
}

export fn noShape() -> Shape {
  return Shape(1e4, vec2f(0.0, -1.0), 0.0, vec2f(0.0));
}

// Rounded rectangle distance and its gradient (after Inigo Quilez).
// Returns (distance, gradient.xy).
export fn sdgRound(p: vec2f, half: vec2f, radius: f32) -> vec3f {
  let r = clamp(radius, 0.0, min(half.x, half.y));
  let w = abs(p) - (half - vec2f(r));
  let s = select(vec2f(-1.0), vec2f(1.0), p >= vec2f(0.0));
  let g = max(w.x, w.y);
  let q = max(w, vec2f(0.0));
  let l = length(q);
  if (g > 0.0) {
    return vec3f(l - r, s * q / max(l, 1e-5));
  }
  let axis = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), w.x > w.y);
  return vec3f(g - r, s * axis);
}

// Edge profiles: height fraction 0 at the outline to 1 a bevel inside, and
// its derivative with respect to depth inside the outline (per px).
//   fillet: a soft quarter round, a visible crease where it meets the floor
//   lens:   a circular bevel, the rounded rim of a thick pane of glass
export fn fillet(inside: f32, bevel: f32) -> vec2f {
  let b = max(bevel, 1e-3);
  let t = clamp(inside / b, 0.0, 1.0);
  let live = select(0.0, 1.0, inside > 0.0 && inside < b);
  return vec2f(sin(t * 1.5707963), live * cos(t * 1.5707963) * 1.5707963 / b);
}

export fn lens(inside: f32, bevel: f32) -> vec2f {
  let b = max(bevel, 1e-3);
  let t = clamp(inside / b, 0.0, 1.0);
  let u = 1.0 - t;
  let root = sqrt(max(1.0 - u * u, 1e-4));
  let live = select(0.0, 1.0, inside > 0.0 && inside < b);
  // The derivative is unbounded at the rim; cap it so normals stay finite.
  return vec2f(root, live * min(u / root, 6.0) / b);
}

fn profile(inside: f32, bevel: f32, mat: u32) -> vec2f {
  if (mat == MAT_GLASS) {
    return lens(inside, bevel);
  }
  return fillet(inside, bevel);
}

// A narrow V groove centred `at` px inside the outline (engraved lines and
// moulded parting lines). Returns (height, dh/d(depth inside)).
export fn groove(inside: f32, at: f32, width: f32, depth: f32) -> vec2f {
  let x = (inside - at) / max(width, 1e-3);
  let g = exp(-x * x);
  return vec2f(-depth * g, depth * 2.0 * x * g / max(width, 1e-3));
}

fn slopeOf(dhdInside: f32, grad: vec2f) -> vec2f {
  // Depth inside grows against the outward gradient.
  return -grad * dhdInside;
}

// ------------------------------------------------------------ the notes list

export fn slabShape(s: Surf, p: vec2f, mat: u32) -> Shape {
  let g = sdgRound(p - s.rect.xy, s.rect.zw, s.shape.y);
  let inside = -g.x;
  let e = s.shape.z;
  let prof = profile(inside, s.shape.w, mat);
  var h = e * prof.x;
  var dh = e * prof.y;
  if (mat == MAT_RETRO) {
    // A moulded parting line a little way in from the slab's edge.
    let line = groove(inside, 9.0, 0.9, 0.7);
    h += line.x;
    dh += line.y;
  } else if (mat == MAT_ANALOG) {
    let line = groove(inside, 6.0, 0.7, 0.6);
    h += line.x;
    dh += line.y;
  }
  return Shape(g.x, g.yz, h, slopeOf(dh, g.yz));
}

// ------------------------------------------------------------ sheets

// The sheet's outline: its edges can bow outward (paper being pushed) and
// its bottom corners can curl up off the desk (paper).
export fn sheetShape(s: Surf, p: vec2f, mat: u32) -> Shape {
  let local = p - s.rect.xy;
  var half = s.rect.zw;
  let along = clamp(local.y / max(half.y, 1.0), -1.0, 1.0);
  let bow = select(s.extra.y, s.extra.z, local.x > 0.0) * (1.0 - along * along);
  half.x += bow;
  var g = sdgRound(local, half, s.shape.y);

  // Curled corners: the bottom right more than the bottom left.
  var curlH = 0.0;
  var curlSlope = vec2f(0.0);
  let curl = s.extra.x;
  if (curl > 0.01) {
    for (var side = 0; side < 2; side++) {
      let sx = select(-1.0, 1.0, side == 0);
      let amount = curl * select(0.45, 1.0, side == 0);
      let corner = vec2f(sx * half.x, half.y);
      let toCorner = local - corner;
      let cd = length(toCorner);
      let reach = 22.0 + 2.6 * amount;
      let u = clamp(1.0 - cd / reach, 0.0, 1.0);
      let up = amount * u * u;
      curlH += up;
      curlSlope += -amount * 2.0 * u / reach * toCorner / max(cd, 1e-3);
      // Seen from above, a corner that lifts pulls in a little.
      g.x += up * 0.22;
    }
  }

  let inside = -g.x;
  let e = s.shape.z;
  let prof = profile(inside, s.shape.w, mat);
  var h = e * prof.x;
  var dh = e * prof.y;
  if (mat == MAT_ANALOG) {
    // An engraved frame line around the graphite plate.
    let line = groove(inside, 11.0, 0.75, 0.9);
    h += line.x;
    dh += line.y;
  }
  let inside01 = clamp(inside, 0.0, 1.0);
  return Shape(g.x, g.yz, h + curlH * inside01, slopeOf(dh, g.yz) + curlSlope * inside01);
}

// The sheet underneath a paper sheet: a second leaf, a touch rotated and
// offset, so each note reads as a small stack rather than a flat card.
export fn underSheetShape(s: Surf, p: vec2f) -> Shape {
  let seed = fract(sin(dot(s.rect.xy, vec2f(12.9898, 78.233))) * 43758.5453);
  let angle = (seed - 0.5) * 0.010 + 0.0035;
  let c = cos(angle);
  let sn = sin(angle);
  let local = p - s.rect.xy - vec2f(1.6, 2.8);
  let rotated = vec2f(c * local.x + sn * local.y, -sn * local.x + c * local.y);
  let g = sdgRound(rotated, s.rect.zw - vec2f(1.0), s.shape.y);
  let e = max(s.shape.z - 2.0, 1.0);
  let prof = fillet(-g.x, s.shape.w);
  return Shape(g.x, g.yz, e * prof.x, slopeOf(e * prof.y, g.yz));
}

// ------------------------------------------------------------ toolbars

export fn stripShape(s: Surf, p: vec2f, mat: u32) -> Shape {
  let local = p - s.rect.xy;
  let g = sdgRound(local, s.rect.zw, 0.0);
  if (g.x > 1.5) {
    return noShape();
  }
  // A single line along the strip's lower edge: engraved on the instrument
  // face, a moulded seam on the plastic case. `shape.z` flips it to the top.
  let edgeY = select(s.rect.w, -s.rect.w, s.shape.z < 0.0);
  let dy = local.y - edgeY + select(1.5, -1.5, s.shape.z < 0.0);
  let width = select(0.8, 0.7, mat == MAT_ANALOG);
  let x = dy / width;
  let k = exp(-x * x) * clamp(0.5 - g.x, 0.0, 1.0) * select(0.8, 1.0, mat == MAT_ANALOG);
  let h = -k;
  let slope = vec2f(0.0, 2.0 * x / width * k);
  return Shape(g.x, g.yz, h, slope);
}

// ------------------------------------------------------------ buttons

export fn keyShape(s: Surf, p: vec2f, mat: u32) -> Shape {
  let local = p - s.rect.xy;
  let g = sdgRound(local, s.rect.zw, s.shape.y);
  if (g.x > 1.0) {
    return Shape(g.x, g.yz, 0.0, vec2f(0.0));
  }
  let inside = -g.x;
  let e = s.shape.z;
  let prof = profile(inside, s.shape.w, mat);
  var h = e * prof.x;
  var dh = e * prof.y;
  var slope = slopeOf(dh, g.yz);
  if (mat == MAT_RETRO && e > 0.0) {
    // Keycaps have a shallow dish, deeper while pressed.
    let inner = max(s.rect.zw - vec2f(s.shape.w), vec2f(1.0));
    let q = local / inner;
    let r2 = min(dot(q, q), 1.0);
    let depth = (0.9 + 1.2 * s.state.y) * clamp(prof.x, 0.0, 1.0);
    h -= depth * (1.0 - r2);
    slope += depth * 2.0 * q / inner * select(0.0, 1.0, dot(q, q) < 1.0);
  }
  return Shape(g.x, g.yz, h, slope);
}

// ------------------------------------------------------------ pane boundary

export fn dividerShape(s: Surf, p: vec2f, mat: u32) -> Shape {
  let local = p - s.rect.xy;
  let hover = max(s.state.x, s.extra.y);
  if (mat == MAT_GLASS) {
    return noShape();
  }
  if (mat == MAT_PAPER) {
    // A small debossed grip that only shows while hovered or dragged.
    let grip = sdgRound(local - vec2f(0.0, s.extra.x), vec2f(1.6, 15.0), 1.6);
    let prof = fillet(-grip.x, 1.4);
    let e = -0.9 * hover;
    return Shape(grip.x, grip.yz, e * prof.x, slopeOf(e * prof.y, grip.yz));
  }
  // Instrument and plastic: a recessed channel with a carriage riding in it.
  let channel = sdgRound(local, vec2f(s.rect.z * 0.42, s.rect.w - 14.0), s.rect.z * 0.42);
  let cprof = fillet(-channel.x, 1.4);
  let depth = select(-2.6, -2.2, mat == MAT_RETRO);
  var h = depth * cprof.x;
  var slope = slopeOf(depth * cprof.y, channel.yz);
  let carriageHalf = select(vec2f(s.rect.z * 0.5, 13.0), vec2f(s.rect.z * 0.62, 16.0), mat == MAT_RETRO);
  let carriage = sdgRound(local - vec2f(0.0, s.extra.x), carriageHalf, select(2.0, 5.0, mat == MAT_RETRO));
  if (carriage.x < 1.0) {
    let rise = select(3.0, 5.5, mat == MAT_RETRO) * (1.0 - 0.35 * s.extra.y) + 0.8 * s.state.x;
    let kprof = fillet(-carriage.x, select(1.5, 3.0, mat == MAT_RETRO));
    let k = clamp(0.5 - carriage.x, 0.0, 1.0);
    h = mix(h, rise * kprof.x, k);
    slope = mix(slope, slopeOf(rise * kprof.y, carriage.yz), k);
    return Shape(carriage.x, carriage.yz, h, slope);
  }
  return Shape(channel.x, channel.yz, h, slope);
}

// ------------------------------------------------------------ drop slot

export fn slotShape(s: Surf, p: vec2f, mat: u32) -> Shape {
  let local = p - s.rect.xy;
  let open = s.extra.x;
  let g = sdgRound(local, s.rect.zw, s.shape.y);
  // An indented outline the size of the sheet that will land there.
  let x = (g.x + 2.0) / 1.4;
  let k = exp(-x * x) * open;
  let depth = select(1.0, 0.6, mat == MAT_GLASS);
  return Shape(g.x, g.yz, -depth * k, g.yz * depth * 2.0 * x / 1.4 * k);
}

// Height of an occluder's top surface, for shadows.
export fn topOf(s: Surf) -> f32 {
  return s.shape.z;
}
