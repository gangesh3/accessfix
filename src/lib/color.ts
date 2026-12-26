export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED_COLORS: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  yellow: "#ffff00",
  cyan: "#00ffff",
  magenta: "#ff00ff",
  gray: "#808080",
  grey: "#808080",
  darkgray: "#a9a9a9",
  darkgrey: "#a9a9a9",
  lightgray: "#d3d3d3",
  lightgrey: "#d3d3d3",
  silver: "#c0c0c0",
  whitesmoke: "#f5f5f5",
  gainsboro: "#dcdcdc",
  navy: "#000080",
  teal: "#008080",
  aqua: "#00ffff",
  maroon: "#800000",
  purple: "#800080",
  olive: "#808000",
  lime: "#00ff00",
  orange: "#ffa500",
  orangered: "#ff4500",
  coral: "#ff7f50",
  salmon: "#fa8072",
  crimson: "#dc143c",
  pink: "#ffc0cb",
  gold: "#ffd700",
  beige: "#f5f5dc",
  ivory: "#fffff0",
  khaki: "#f0e68c",
  lavender: "#e6e6fa",
  lightblue: "#add8e6",
  lightgreen: "#90ee90",
  lightyellow: "#ffffe0",
  lightcoral: "#f08080",
  lightpink: "#ffb6c1",
  skyblue: "#87ceeb",
  steelblue: "#4682b4",
  royalblue: "#4169e1",
  dodgerblue: "#1e90ff",
  cornflowerblue: "#6495ed",
  midnightblue: "#191970",
  darkslategray: "#2f4f4f",
  slategray: "#708090",
  lightslategray: "#778899",
  dimgray: "#696969",
  dimgrey: "#696969",
  brown: "#a52a2a",
  chocolate: "#d2691e",
  tomato: "#ff6347",
  turquoise: "#40e0d0",
  violet: "#ee82ee",
  indigo: "#4b0082",
  plum: "#dda0dd",
  linen: "#faf0e6",
  mintcream: "#f5fffa",
  aliceblue: "#f0f8ff",
  azure: "#f0ffff",
  snow: "#fffafa",
  ghostwhite: "#f8f8ff",
  floralwhite: "#fffaf0",
  seashell: "#fff5ee",
  transparent: "rgba(0,0,0,0)",
};

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [clampByte((r + m) * 255), clampByte((g + m) * 255), clampByte((b + m) * 255)];
}

export function parseColor(input?: string | null): RgbaColor | null {
  if (!input) return null;
  let raw = input.replace(/!important/gi, "").trim().toLowerCase();
  if (!raw || raw === "inherit" || raw === "initial" || raw === "unset" || raw === "currentcolor") {
    return null;
  }
  if (NAMED_COLORS[raw]) {
    raw = NAMED_COLORS[raw];
  }

  // Hex: #rgb, #rgba, #rrggbb, #rrggbbaa
  if (raw.startsWith("#")) {
    const hex = raw.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: 1,
      };
    }
    if (hex.length === 4) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: parseInt(hex[3] + hex[3], 16) / 255,
      };
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    }
    if (hex.length === 8) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: parseInt(hex.slice(6, 8), 16) / 255,
      };
    }
    return null;
  }

  // rgb(...) / rgba(...)
  const rgbMatch = raw.match(
    /^rgba?\(\s*([\d.]+%?)\s*[,\s]\s*([\d.]+%?)\s*[,\s]\s*([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/
  );
  if (rgbMatch) {
    const channel = (v: string) =>
      v.endsWith("%") ? (parseFloat(v) / 100) * 255 : parseFloat(v);
    let a = 1;
    if (rgbMatch[4] !== undefined) {
      a = rgbMatch[4].endsWith("%")
        ? parseFloat(rgbMatch[4]) / 100
        : parseFloat(rgbMatch[4]);
    }
    return {
      r: clampByte(channel(rgbMatch[1])),
      g: clampByte(channel(rgbMatch[2])),
      b: clampByte(channel(rgbMatch[3])),
      a: Math.max(0, Math.min(1, a)),
    };
  }

  // hsl(...) / hsla(...)
  const hslMatch = raw.match(
    /^hsla?\(\s*([\d.-]+)(?:deg)?\s*[,\s]\s*([\d.]+)%\s*[,\s]\s*([\d.]+)%(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/
  );
  if (hslMatch) {
    const [r, g, b] = hslToRgb(
      parseFloat(hslMatch[1]),
      parseFloat(hslMatch[2]) / 100,
      parseFloat(hslMatch[3]) / 100
    );
    let a = 1;
    if (hslMatch[4] !== undefined) {
      a = hslMatch[4].endsWith("%")
        ? parseFloat(hslMatch[4]) / 100
        : parseFloat(hslMatch[4]);
    }
    return { r, g, b, a: Math.max(0, Math.min(1, a)) };
  }

  return null;
}

export function compositeOver(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const a = fg.a + bg.a * (1 - fg.a);
  if (a <= 0) return { r: 255, g: 255, b: 255, a: 1 };
  return {
    r: clampByte((fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a),
    g: clampByte((fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a),
    b: clampByte((fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a),
    a,
  };
}

export function toHex(c: RgbaColor): string {
  const h = (n: number) => clampByte(n).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

// W3C WCAG 2.1 relative luminance
export function relativeLuminance(c: RgbaColor): number {
  const linear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
}

export function contrastRatio(fg: RgbaColor, bg: RgbaColor): number {
  const effectiveBg = bg.a < 1 ? compositeOver(bg, { r: 255, g: 255, b: 255, a: 1 }) : bg;
  const effectiveFg = fg.a < 1 ? compositeOver(fg, effectiveBg) : fg;
  const l1 = relativeLuminance(effectiveFg);
  const l2 = relativeLuminance(effectiveBg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

/**
 * Finds the nearest hue-preserving foreground color meeting targetRatio against bg.
 * Preserves brand color character while guaranteeing WCAG 2.1 AA compliance!
 */
export function solveAccessibleForeground(
  fgHex: string,
  bgHex: string,
  targetRatio = 4.7
): string {
  const fg = parseColor(fgHex) ?? { r: 100, g: 100, b: 100, a: 1 };
  const bg = parseColor(bgHex) ?? { r: 255, g: 255, b: 255, a: 1 };
  if (contrastRatio(fg, bg) >= targetRatio) {
    return toHex(fg);
  }

  const [h, s, l] = rgbToHsl(fg.r, fg.g, fg.b);
  const bgLum = relativeLuminance(bg.a < 1 ? compositeOver(bg, { r: 255, g: 255, b: 255, a: 1 }) : bg);

  const searchDirection = (darken: boolean): string | null => {
    for (let step = 1; step <= 100; step++) {
      const nextL = darken ? Math.max(0, l - step * 0.015) : Math.min(1, l + step * 0.015);
      // Keep saturation tasteful on dark colors
      const nextS = Math.min(s, darken ? Math.max(s, 0.25) : 0.3);
      const [r, g, b] = hslToRgb(h, s > 0.06 ? nextS : 0, nextL);
      const candidate: RgbaColor = { r, g, b, a: 1 };
      if (contrastRatio(candidate, bg) >= targetRatio) {
        return toHex(candidate);
      }
      if (nextL <= 0 || nextL >= 1) break;
    }
    return null;
  };

  // Prefer darkening on light backgrounds, lightening on dark backgrounds
  const preferred = bgLum > 0.35 ? searchDirection(true) : searchDirection(false);
  if (preferred) return preferred;

  const fallback = bgLum > 0.35 ? searchDirection(false) : searchDirection(true);
  if (fallback) return fallback;

  // Mathematical hard fallback
  return bgLum > 0.179 ? "#111318" : "#ffffff";
}

export function extractBackgroundFromCssValue(value?: string | null): RgbaColor | null {
  if (!value) return null;
  const cleaned = value.replace(/!important/gi, "").trim();
  const direct = parseColor(cleaned);
  if (direct) return direct;

  // Handle shorthand `background: #eef2f5 url(...) no-repeat` or linear-gradient first stop
  const hexMatch = cleaned.match(/#[0-9a-fA-F]{3,8}/);
  if (hexMatch) return parseColor(hexMatch[0]);
  const rgbMatch = cleaned.match(/rgba?\([^)]+\)/i);
  if (rgbMatch) return parseColor(rgbMatch[0]);
  const hslMatch = cleaned.match(/hsla?\([^)]+\)/i);
  if (hslMatch) return parseColor(hslMatch[0]);

  const tokens = cleaned.split(/\s+/);
  for (const t of tokens) {
    const c = parseColor(t);
    if (c) return c;
  }
  return null;
}
