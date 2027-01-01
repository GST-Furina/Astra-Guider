export const motion = {
  reduce: false,
  quick: false,
  space: true,
  shine: .65,
  orbitSpeed: 1,
  speed: 1,
  bounce: 1,
};
export function spring(x: number, paint: (x: number, v: number) => void) {
  let v = 0,
    goal = x,
    id = 0,
    last = 0;
  function step(t: number) {
    let dt = Math.min(0.034, (t - last) / 1000) * motion.speed;
    last = t;
    for (let i = 0; i < 6; i++) {
      v += (((goal - x) * 390 - v * (40 - 12 * motion.bounce)) * dt) / 6;
      x += (v * dt) / 6;
    }
    if (motion.reduce || Math.abs(x - goal) + Math.abs(v) < 0.015) {
      x = goal;
      v = 0;
      id = 0;
    } else id = requestAnimationFrame(step);
    paint(x, v);
  }
  return (to: number, kick = 0, immediate = false) => {
    goal = to;
    if (immediate) {
      cancelAnimationFrame(id);
      id = v = 0;
      x = to;
      paint(x, 0);
      return;
    }
    v += kick;
    if (!id) {
      last = performance.now();
      id = requestAnimationFrame(step);
    }
  };
}
