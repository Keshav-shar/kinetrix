// Geometry of the background scene (bg-light.svg / bg-dark.svg), in SVG user units.
// Shared by tools/make-background.ts, which draws it, and Splash.tsx, whose sun has to land exactly on it.
export const SCENE = { w: 1600, h: 1000, cell: 10 };

/** Pixel sun: centre cell's corner, radius, and the share of the radius that is solid (the rim is a checker dither). */
export const SUN = { x: 1310, y: 210, r: 120, solid: 0.55 };

/** Red light leak behind the sun, as fractions of the scene's box. */
export const LEAK = { x: 0.85, y: 0.12, r: 0.6 };

/** Is the cell `dx, dy` cells from the sun's centre lit? `even` is the cell's checker parity. */
export function sunCell(dx: number, dy: number, even: boolean, r = SUN.r / SCENE.cell): boolean {
  const d = Math.hypot(dx, dy) / r;
  return d <= 1 && (even || d < SUN.solid);
}
