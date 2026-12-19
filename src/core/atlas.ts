import type { Star, Vec2 } from "./coords.ts";

// C06's normalized layout in a stable 32 × 18 drawing plane. Never used for distances.
export function schematicPoints(stars: readonly Star[]): Map<string, Vec2> {
  const result = new Map<string, Vec2>();
  const radius = Math.max(1, ...stars.map(s => s.distanceLy));
  for (const star of stars) {
    const angle = star.raDeg * Math.PI / 180;
    const r = .38 * Math.sqrt(star.distanceLy / radius);
    const u = .5 + r * Math.cos(angle);
    const v = .535 + r * Math.sin(angle);
    let x = u, y = v;
    for (let i = 1; i <= 192; i++) {
      const crowded = Array.from(result.values()).some(p =>
        Math.hypot((p.x / 32 + .5 - x) * 1.65, .5 - p.y / 18 - y) < .124);
      if (!crowded) break;
      const a = angle + i * 2.4, d = .023 * Math.sqrt(i);
      x = Math.min(.89, Math.max(.11, u + d * Math.cos(a)));
      y = Math.min(.88, Math.max(.17, v + d * Math.sin(a)));
    }
    result.set(star.id, { x: (x - .5) * 32, y: (.5 - y) * 18 });
  }
  return result;
}
