/** Colour maths for accessible accents (WCAG relative luminance and contrast). */
const hexToRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const toHex = (rgb: number[]) => `#${rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('')}`;
const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const luminance = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map(lin) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

/**
 * Makes a user-picked accent usable in the current mode: nudged toward black (light mode) or
 * white (dark mode) until it reaches 4.5:1 against the surface, so accent text stays readable.
 */
export function readableAccent(accent: string, surface: string, dark: boolean): string {
  let rgb = hexToRgb(accent);
  for (let i = 0; i < 20 && contrast(toHex(rgb), surface) < 4.5; i++) {
    rgb = rgb.map((c) => (dark ? c + (1 - c) * 0.12 : c * 0.88)) as [number, number, number];
  }
  return toHex(rgb);
}
