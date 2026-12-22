// The material presets: what each part of the interface is made of, how
// high it stands, how it moves and how the shared lamp treats it.
//
// Elevations and radii are CSS px. `key` elevations are functions of the
// button's hover and press state, so each material has its own feel:
// paper buttons are printed and only emboss under the pointer, glass beads
// up, the instrument's controls are recessed wells, the plastic case has
// raised keycaps with real travel.

export const MATERIALS = [
    { id: 'off', name: 'Classic' },
    { id: 'paper', name: 'Paper', gpu: 0 },
    { id: 'glass', name: 'Glass', gpu: 1 },
    { id: 'analog', name: 'Analog', gpu: 2 },
    { id: 'retro', name: 'Retro', gpu: 3 },
    { id: 'eink', name: 'E-ink', gpu: 4 }
];

export const LIGHTS = [
    { id: 'lamp', name: 'Desk lamp', kelvin: 3300 },
    { id: 'studio', name: 'Studio', kelvin: 5600 }
];

const SPRINGS = {
    // Paper is light: it lifts quickly and settles with a little float.
    paper: { lift: { stiffness: 170, damping: 15 }, hover: { stiffness: 260, damping: 28 }, press: { stiffness: 700, damping: 34 }, rect: { stiffness: 210, damping: 21 } },
    // Glass moves like something heavy in liquid: smooth, a slight overshoot.
    glass: { lift: { stiffness: 140, damping: 16 }, hover: { stiffness: 200, damping: 24 }, press: { stiffness: 520, damping: 26 }, rect: { stiffness: 170, damping: 19 } },
    // The instrument is precise: critically damped, no bounce anywhere.
    analog: { lift: { stiffness: 320, damping: 36 }, hover: { stiffness: 420, damping: 41 }, press: { stiffness: 1100, damping: 66 }, rect: { stiffness: 300, damping: 35 } },
    // Plastic keys snap down and spring back with a click of overshoot.
    retro: { lift: { stiffness: 260, damping: 24 }, hover: { stiffness: 380, damping: 32 }, press: { stiffness: 1500, damping: 30 }, rect: { stiffness: 260, damping: 25 } },
    // An e-ink panel doesn't animate: things are simply where they are next.
    eink: { lift: { stiffness: 1600, damping: 80 }, hover: { stiffness: 1600, damping: 80 }, press: { stiffness: 1600, damping: 80 }, rect: { stiffness: 1600, damping: 80 } }
};

export const PRESETS = {
    paper: {
        lampRadius: 150,     // a broad soft source: soft shadows
        lampHeight: 1150,
        ambient: 0.44,
        springs: SPRINGS.paper,
        slab: { radius: 0, elevation: 3, bevel: 1.2 },
        drawerElevation: 22,
        sheet: { radius: 2.5, elevation: 5, active: 2, bevel: 1.2, curl: 2.2 },
        strips: false,
        key: { radius: 8, bevel: 2.5, elevation: (hover, press) => 1.1 * hover - 1.5 * press },
        ghost: 34,
        gap: 10
    },
    glass: {
        lampRadius: 180,
        lampHeight: 1250,
        ambient: 0.5,
        springs: SPRINGS.glass,
        slab: { radius: 18, elevation: 10, bevel: 14 },
        drawerElevation: 26,
        sheet: { radius: 16, elevation: 12, active: 2, bevel: 14, curl: 0 },
        strips: false,
        key: { radius: 10, bevel: 6, elevation: (hover, press) => 4.5 * hover - 1.5 * press },
        ghost: 40,
        gap: 12
    },
    analog: {
        lampRadius: 80,      // a smaller, harder source: crisper shadows, sharper highlights
        lampHeight: 1050,
        ambient: 0.36,
        springs: SPRINGS.analog,
        slab: { radius: 4, elevation: 6, bevel: 2 },
        drawerElevation: 20,
        sheet: { radius: 5, elevation: 4, active: 1.2, bevel: 1.6, curl: 0 },
        strips: true,
        key: { radius: 6, bevel: 1.3, elevation: (hover, press) => -2.2 - 1.6 * press + 0.5 * hover },
        ghost: 30,
        gap: 12
    },
    retro: {
        lampRadius: 130,
        lampHeight: 1100,
        ambient: 0.42,
        springs: SPRINGS.retro,
        slab: { radius: 14, elevation: 9, bevel: 8 },
        drawerElevation: 22,
        // Notes are recessed label inserts in the case; the active one sits a little shallower.
        sheet: { radius: 10, elevation: -3.6, active: 1.2, bevel: 3, curl: 0 },
        strips: true,
        key: { radius: 7, bevel: 4.5, elevation: (hover, press) => 6.5 + 0.8 * hover - 4.6 * press },
        ghost: 28,
        gap: 12
    },
    eink: {
        lampRadius: 900,     // an even front light: no shadows to speak of
        lampHeight: 1600,
        ambient: 0.6,
        focusFloor: [0.55, 0.62], // focus dims the front light outside the pool, gently
        springs: SPRINGS.eink,
        slab: { radius: 0, elevation: 0.5, bevel: 0.6 },
        drawerElevation: 6,
        sheet: { radius: 2, elevation: 0.7, active: 0, bevel: 0.6, curl: 0 },
        strips: false,
        key: { radius: 4, bevel: 0.5, elevation: () => 0 },
        ghost: 5,
        gap: 10,
        still: true          // backgrounds become a still, dithered print
    }
};

export function materialById(id) {
    return MATERIALS.find((m) => m.id === id) || null;
}
