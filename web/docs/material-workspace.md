# Material workspace: how it works

The material workspace renders the notes app as physical surfaces with WGSL, using [vgpu](https://vgpu.sh) 0.6.0 on WebGPU. The HTML stays where it was and does everything it did: editing, selection, focus, accessibility, hit testing and scrolling. The GPU paints only the material *under and around* the text, on one canvas behind the page.

This document covers the rendering architecture, the shaders, the material system, the split-pane motion, focus lighting, performance, fallbacks and testing.

## Screenshots

Light scheme, Blank theme, three panes (two notes and a schedule), no background. They were rendered headless with SwiftShader at the low quality tier (1× DPR) through the `?capture=1` hook. The glass and analog shots were taken before the last tuning pass (warmer glass desk, softer brushed metal).

| Paper | Glass |
| --- | --- |
| ![Paper](screenshots/paper-light-split.webp) | ![Glass](screenshots/glass-light-split.webp) |
| **Analog** | **Retro** |
| ![Analog](screenshots/analog-light-split.webp) | ![Retro](screenshots/retro-light-split.webp) |

## Files

| File | What it does |
| --- | --- |
| `src/gpu/context.js` | The single vgpu context. Imports vgpu lazily, picks the quality tier, and turns any GPU failure into the CSS fallback |
| `src/workspace/stage.js` | Owns the canvas. Schedules frames on demand and draws either the classic background or the workspace |
| `src/workspace/index.js` | Material settings, the CSS mode classes, the active pane, the lamp and focus pool, and the scene uniforms. Builds each frame |
| `src/workspace/tracker.js` | Measures the surfaces in the DOM, runs their hover, press and lift springs, and packs them into GPU records |
| `src/workspace/renderer.js` | GPU resources and the three passes (floor, light, shade) |
| `src/workspace/materials.js` | The four presets: geometry, springs and lamp per material |
| `src/workspace/panes.js` | Resizable pane boundaries, the drag ghost and drop slot, and FLIP spring animation for opening, closing and reordering |
| `src/workspace/dynamics.js` | Springs, exponential approach, black-body colour, CSS colour parsing |
| `src/workspace/shaders/geometry.wgsl` | Record layout, the scene uniform, and the SDF shape of each kind of surface in each material |
| `src/workspace/shaders/light.wgsl` | Soft shadows, contact occlusion and glass caustics |
| `src/workspace/shaders/shade.wgsl` | Per-pixel surface selection and the four material shaders |
| `src/workspace/workspace.css` | Material layout and palettes, the CSS rendering of each material, and the transparency in GPU mode |
| `src/backdrop/index.js` | The animated backgrounds. They no longer own a canvas: they render on request into the stage's canvas, or into the workspace's floor |

## Architecture

```
            DOM (real elements, always on top)
  ┌──────────────────────────────────────────────────┐
  │ #sidebar  .entry-pane  .pane-title  buttons  ... │  transparent in GPU mode
  └──────────────────────────────────────────────────┘
        │ getBoundingClientRect, once per rendered frame
        ▼
  tracker.js ── springs (hover, press, lift, active) ──► Float32Array records
        │                                                (storage buffer, ≤96 × 80 B)
        ▼
  index.js ── lamp, focus pool, palette from CSS vars ──► Scene uniform (shared)
        │
        ▼                         one vgpu frame, one submit
  ┌───────────┐   ┌───────────────────────┐   ┌──────────────────────────────┐
  │ floor     │   │ light (cached)        │   │ shade                        │
  │ background│──►│ shadows, AO, caustics │──►│ which surface is on top,     │──► canvas
  │ ⅓–½ res   │   │ ⅓–½ res, only when    │   │ its normal, its material,    │   behind
  │ if enabled│   │ geometry or lamp move │   │ the shared lamp; full res    │   the page
  └───────────┘   └───────────────────────┘   └──────────────────────────────┘
```

### One context, one canvas

The background canvas (`#backdrop`) became the stage. One `Gpu` and one surface serve the classic animated backgrounds and the workspace. With a material on, the background renders into a floor texture that the desk samples. vgpu is imported only when something needs it (`import('vgpu')`), so Classic with no background never loads it.

### DOM to GPU

This follows the same idea as PortalGL's DOM-to-GPU positioning, without React. The tracker finds the elements to paint with selectors: the notes list, panes, pane title bars, the list footer, buttons in fixed positions, pane boundaries, the drop slot and the drag ghost. It measures them with `getBoundingClientRect` once per rendered frame. That box includes any transform a pane is animating with, so a sheet flying into place is drawn exactly where its text is.

Only surfaces that never scroll are painted. Rows in the notes list and schedule events scroll, and drawing them on the GPU would make them lag behind the compositor by a frame. They stay CSS, styled to match each material.

Each surface becomes a 20-float record:

```
rect   center.xy, half-size.xy (CSS px)
shape  kind, corner radius, elevation (negative = recessed), bevel width
state  hover, press, lift, active        (spring values)
extra  per kind: sheet curl, left/right edge bow, fade | divider grip, drag
       | key primary-tint, parent height | slot openness
tint   page colour of a pane (linear), w = has colour
```

A `MutationObserver` marks the list stale when panes or buttons come and go. Mutations inside the editor, the notes list, schedules, popovers and toasts are ignored, so typing never re-runs discovery. A `ResizeObserver` and pointer and focus listeners mark the frame dirty.

### Rendering on demand

`requestRender()` schedules one animation frame, and a frame requests another only while something moves: a spring, a pane animation, the lamp gliding to another pane, or an animated background. Background frames are throttled to the background's own rate (30 fps). An idle page with a still or no background draws nothing, and hidden tabs never draw. In headless Chromium with SwiftShader, two idle seconds produce zero frames.

### The light pass (cached)

`light.wgsl` runs at ⅓–½ resolution into an `rgba8unorm` target:

- **r: lamp visibility.** Every raised surface is an occluder. A ray from the receiver toward the lamp is projected onto the occluder's height plane (`q = p + l.xy · gap / l.z`), and the occluder's rounded-rect SDF is evaluated there. The penumbra widens with the gap and the lamp's radius (`gap · radius / distance`), which gives contact-hardening shadows without ray marching. Glass occludes only partly (0.34), and a fading sheet fades its shadow.
- **g: ambient occlusion.** A short falloff outside each surface's edge, scaled by its height, plus the inner walls of recessed wells.
- **b: caustics.** A band of focused light just outside the lamp-facing bevel of glass panes.

The pass re-runs only when a hash of the record geometry, lamp position, material or viewport changes. Hover and press are left out of the hash because their shadow change is invisible. While you type, or while only the background animates, the shade pass reuses the cached map.

### The shade pass

`shade.wgsl` runs at the material's device pixel ratio. For each pixel:

1. **gather** loops the records with a 40 px bounds early-out and works out which surface is on top. For glass, sheet SDFs are smooth-unioned (polynomial smooth-min, as in vgpu's liquid-layout example). The blend radius grows near the boundary you are dragging, which is the surface tension. Otherwise the topmost sheet wins; animating sheets are packed last. Strips, keys, dividers and slots add relief (height and slope) on top of their base surface.
2. **Normal** comes from the edge profile (a fillet for most materials, a lens profile for glass), relief, and a per-material micro-normal.
3. **One lighting model.** A key lamp with colour temperature, soft 1/(1+(d/2400)²) falloff and a focus pool, plus a sky term, both dimmed by the light map. Every material uses it; what changes is how each surface answers it (below).
4. **Tone**: linear up to 0.8, then a soft shoulder, so theme colours come out as themselves and highlights roll off. The result is converted to sRGB and dithered.

The lamp's key gain is normalised in JS, so a flat surface at the centre of the pool receives exactly 1 (key + ambient). The theme's `--paper` colour shows as itself where you are looking.

## The materials

Each preset in `materials.js` sets lamp size and height, ambient, springs per interaction, and the geometry of the slab, sheets and keys. Each shader in `shade.wgsl` responds to light differently.

| | Paper | Glass | Analog | Retro |
| --- | --- | --- | --- | --- |
| Lamp | broad (r 150): soft shadows | broadest (r 180) | small (r 80): crisp shadows, sharp highlights | medium |
| Sheets | 2.5 px corners, raised 5 px, curled bottom corners, a second leaf underneath | 16 px corners, raised 12 px, 14 px lens bevel | graphite plate, engraved frame 11 px in, LED | recessed −3.6 px label insert |
| Buttons | printed; emboss under the pointer, press in | bead up 4.5 px on hover | recessed wells that sink further when pressed | raised 6.5 px keycaps, 4.6 px travel |
| Response to light | wrapped diffuse, fibres and tooth, faint sheen, bounce light onto the desk | frosted transmission of what's behind, refraction at the bevel, Fresnel, sharp highlight, hairline rim, caustics | brushed-metal anisotropic sheen, satin graphite, engraved lines catching the lamp | satin plastic with moulded stipple, smoother insert |
| Motion | light, floaty lift (k 170, c 15); sheets bow when a boundary is dragged quickly | heavy, slight overshoot; panes reach for each other at a held boundary | critically damped everywhere | stiff keys that snap down and spring back |
| Desk | felt blotter | studio sweep with warm and cool pools (plus the accent if it is a real colour) | speckled graphite | stippled case |

E-ink is described separately below, because it mostly removes things.

Materials keep the colour themes. Paper, Glass and Retro read `--paper`, `--shelf`, `--accent` and `--ink`, so the themes still apply. Paper and Retro adjust a few theme colours in `workspace.css` to suit the material. Analog is always dark, uses the theme's accent when it is vivid, and amber otherwise.

With an animated background on, the background becomes the desk. Paper and Retro sheets let it through by **Note opacity**, and glass frosts over it (Note opacity sets the frost). With backgrounds off, each material has its own procedural desk.

### E-ink

E-ink is the opposite of the other four: almost nothing to render and nothing that moves, which makes it the cheapest material and probably the most readable.

- **Look**: matte e-paper greys with near-black ink, a fine microcapsule grain, no highlights (flat normal, wrapped diffuse), and a light so broad (radius 900) that shadows shrink to hairlines. Structure comes from CSS rules: a 1 px outline around panes and the list, a rule under each title, and a 2 px ink rule under the title of the note you are in. Page colours keep 30% of their saturation, like colour e-paper. Dark schemes and the dark themes get the inverted mode e-readers offer. It is monochrome on every theme.
- **No motion**: springs are stiff and critically damped, FLIP and drop animations are skipped, the drag ghost doesn't tilt, CSS transitions are off, and an animated background is drawn only when the page redraws, as a still 5-level Bayer-dithered greyscale print.
- **Refresh flash**: when notes open, close or move (a `MutationObserver` on `#entry-content` watching for panes), the note area goes to ink and then white over 0.34 s before showing the new layout, like a panel's full refresh. Entering or leaving focus mode, or switching to E-ink, refreshes the whole screen. The flash is drawn under the text, so text vanishes into the dark phase as it would on a real panel. It is one flash per change, never repeated, and skipped entirely with reduced motion. Region and progress are the `flash` field and `quality.w` of the scene uniform.
- **Buttons** are flat. They get an ink outline under the pointer and invert while pressed (CSS).
- **Focus** dims the front light outside the pool to about 55–60% (gentler than the other materials).
- **Idle**: after a refresh nothing draws, even with a background on.

## Fluid split panes

All of this is real layout. The GPU only reads the resulting boxes.

- **Boundaries.** A `.pane-divider` (role `separator`, focusable) sits between every two panes. `normalizeDividers` keeps exactly one between neighbours. Dragging follows the pointer exactly, and widths are stored as flex-grow ratios so they survive window resizes. Arrow keys, Shift+arrows, Home, End and Enter (equalise) work, and `aria-valuenow` reports the split.
- **Material edges.** While you drag a boundary, paper sheets bow in proportion to drag velocity (edge bow in the sheet SDF). Glass panes neck toward each other around the pointer: the smooth-union radius rises with a Gaussian centred on the grip. Analog and Retro show a carriage moving in a channel.
- **Dragging a note from the list.** The browser's drag image is replaced with a transparent pixel and a DOM card that follows the pointer on a spring and tilts with horizontal velocity. The GPU draws its shadow at 30–40 px elevation, so it visibly lifts. The pane it heads for rises slightly to meet it. A `.pane-slot` flex item opens at the insertion point, which is chosen from the cursor (before or after the hovered pane's midpoint), so the panes really make room. On drop, the new pane is inserted there and springs from the ghost's box into place; its text fades in after the sheet lands.
- **Closing.** A fixed-position, inert clone lifts and fades while the neighbours close the gap (FLIP).
- **Reordering** (dragging a pane's title bar onto another pane): every pane slides to its new place.

HTML5 drag-and-drop still does the data transfer, so drops behave exactly as before. If `setDragImage` throws, the browser's own drag image is used. On narrow screens (≤720 px) panes stack vertically and the slot and boundary are not used. With reduced motion, springs are critically damped and FLIP is skipped.

## Focus lighting

Focus mode is the existing sidebar toggle (Ctrl+\). The workspace adds light to it:

- The lamp hangs above and to the left of the **active pane** (the last one focused or clicked) and glides to another pane when you switch (τ 0.55 s). It lowers a little in focus mode, and the shadows tighten.
- The **focus pool**, an elliptical spot over the active pane, eases in over about a second. Outside it, key light drops to about 20–30% and ambient to 30–42%, so the room falls dim without going dark. In a split without focus mode, a faint pool (14%) still marks where you are.
- Other panes' text dims to 50% via CSS. Pane toolbar buttons dim and come back on hover.
- **Follow writing** (optional): the pool moves to the line with the caret. It updates only after typing pauses (450 ms debounce), only when the caret has moved about three lines (72 px), and it eases slowly (τ 0.9 s). Nothing moves while you type.
- **Desk lamp** (3300 K) or **Studio** (5600 K): a black-body colour mixed at 24% into white, so it casts a tint without recolouring the theme.
- Materials answer the light in their own way: paper scatters it onto the desk, glass throws caustics and catches highlights on its bevels, and analog gets a brushed sheen and engraved lines that catch the lamp.

## Performance

- **Idle costs nothing.** No frames run unless something moves.
- **Typing** doesn't re-render. Mutations inside editors are ignored, and text isn't drawn by the GPU.
- **The light map is cached** and only re-renders when geometry or the lamp changes.
- **Reduced resolution where it can't be seen**: the light map and floor at ½ (high tier) or ⅓ (low tier) of CSS resolution, sampled bilinearly.
- **Quality tiers.** `low` is chosen for software adapters (SwiftShader, llvmpipe), ≤4 cores or ≤4 GB of memory (most Chromebooks). Low means shade at 1× DPR, a ⅓-resolution light map and one glass sample instead of four. `high` caps DPR at 1.5. If the 75th-percentile animated frame takes over 28 ms, the stage drops to low once. `?quality=` overrides.
- **No per-frame allocation.** The record buffer, targets, effects and the uniform block are created once and resized in place. The tracker writes into one `Float32Array`. vgpu skips uniform uploads when the bytes haven't changed.
- **Bounded shader cost.** At most 96 records, with an early-out on bounds in both passes. The shade pass costs O(pixels × nearby surfaces).
- **Power**: `powerPreference: 'low-power'`.

These figures are design targets. They have **not been measured on real integrated graphics** (see Limitations).

## Fallbacks and switching it off

- **Classic** in the Material picker, or `?material=off`, turns the experiment off completely. vgpu isn't loaded unless a background is on.
- **No WebGPU**, adapter or device failure, a shader compile error or device loss: `failGpu()` disposes the context, removes `html.gpu-material`, and the CSS rendering of the material takes over. That rendering uses box-shadows, gradients, `backdrop-filter` for glass, and an SVG noise texture for paper. `?gpu=0` forces it.
- `prefers-reduced-motion`: springs become critically damped, FLIP and drop animations are skipped, the lamp moves almost instantly, and backgrounds hold still.

## Persistence and compatibility

The setting is saved in the app's existing snapshot as `material: { id, light, follow }`, next to `theme` and `backdrop`. It is stored in IndexedDB and synced across tabs like the rest. Older snapshots have no `material` key and get the default; on this branch the default is Paper. Note data is unchanged. Pane widths aren't saved, as before. The standalone bookmarklet is untouched.

## Testing notes

- WGSL is validated by compiling the pipelines in Chromium (SwiftShader). Node's Dawn has no adapter in this environment, and `vgpu check` only parses.
- Headless Chromium here can't present a WebGPU canvas. `?capture=1` is a test hook: the workspace renders offscreen, frames are read back into a 2D canvas over the real one, and `window.__captured`, `__frames`, `__moving` and `__records` are exposed. It also waits for each frame to finish before submitting another, because nothing else throttles offscreen frames.
- Two bugs found that way:
  - The `@vgpu/wgsl` minifier doesn't rename identifiers in `switch` case labels, so `case KIND_SLAB:` fails to compile after minification. The shaders use literal case values with a comment.
  - Consts exported from an imported module aren't visible to the importing shader, so the kind and material consts are declared in each entry shader.
