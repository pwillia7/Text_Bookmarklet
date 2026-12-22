// Small motion helpers: a damped spring, a frame-rate independent
// exponential approach, and the colour of a lamp at a temperature.

const SUBSTEP = 1 / 240;

// Advances a unit-mass spring { value, velocity } toward `target`; stable for
// any frame time. Returns true while it is still moving.
export function stepSpring(spring, target, dt, config) {
    let remaining = Math.min(Math.max(dt, 0), 0.1);
    const { stiffness, damping } = config;
    while (remaining > 1e-6) {
        const h = Math.min(SUBSTEP, remaining);
        const acceleration = stiffness * (target - spring.value) - damping * spring.velocity;
        spring.velocity += acceleration * h;
        spring.value += spring.velocity * h;
        remaining -= h;
    }
    if (Math.abs(target - spring.value) < 1e-3 && Math.abs(spring.velocity) < 1e-2) {
        spring.value = target;
        spring.velocity = 0;
        return false;
    }
    return true;
}

export function spring(value = 0) {
    return { value, velocity: 0 };
}

// Critically damped and quick: no overshoot, for prefers-reduced-motion.
export function calm(config) {
    const stiffness = Math.max(config.stiffness, 600);
    return { stiffness, damping: 2 * Math.sqrt(stiffness) };
}

// Exponential approach with time constant tau seconds.
export function approach(current, target, dt, tau) {
    if (tau <= 0) return target;
    return target + (current - target) * Math.exp(-Math.max(dt, 0) / tau);
}

function srgbToLinear(v) {
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

// Linear RGB of a black body at `kelvin`, scaled to unit luminance
// (Tanner Helland's fit of the CIE data, 1000 K to 40000 K).
export function blackBody(kelvin) {
    const t = Math.min(40000, Math.max(1000, kelvin)) / 100;
    const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
    const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
    const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    const rgb = [r, g, b].map((c) => srgbToLinear(Math.min(255, Math.max(0, c)) / 255));
    const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    return rgb.map((c) => c / Math.max(lum, 1e-4));
}

// '#rrggbb', '#rgb' or 'rgb(r, g, b)' to linear RGB, or null.
export function cssColorToLinear(value) {
    if (!value) return null;
    const v = value.trim();
    let rgb = null;
    if (v[0] === '#') {
        let h = v.slice(1);
        if (h.length === 3) h = h.split('').map((c) => c + c).join('');
        const n = parseInt(h.slice(0, 6), 16);
        if (!isNaN(n)) rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    } else {
        const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(v);
        if (m) rgb = [+m[1], +m[2], +m[3]];
    }
    return rgb ? rgb.map((c) => srgbToLinear(c / 255)) : null;
}

export function luminance(rgb) {
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
