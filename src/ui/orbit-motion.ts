// Time-based orbit dynamics. Angles are radians, velocities are radians/second.
const clamp = (v:number, low:number, high:number) => Math.min(high, Math.max(low, v));
export class OrbitMotion {
  angle = 0;
  tilt = .56;
  scale = 1;
  dragging = false;
  private lastInput = 0;
  private glide = 0;
  private spin = 0;
  private wheelLeft = 0;
  private zoom = 1;
  private resumeAt = 0;
  private last: number;

  constructor(now:number) {
    this.last = now;
    this.resumeAt = now + 1100;
  }

  start(now:number) {
    this.dragging = true;
    this.lastInput = now;
    this.wheelLeft = this.glide = this.spin = 0;
  }

  drag(dx:number, dy:number, now:number) {
    if (!this.dragging) return;
    const dt = clamp((now-this.lastInput)/1000, .005, .09);
    this.lastInput = now;
    const delta = dx * .005;
    this.angle += delta;
    this.tilt = clamp(this.tilt + dy*.0024, .4, .8);
    this.glide += (clamp(delta/dt,-2.5,2.5)-this.glide) * (1-Math.exp(-dt/.048));
  }

  end(now:number, cancel=false) {
    this.dragging = false;
    this.last = now;
    if (cancel || now-this.lastInput>85) this.glide = 0;
    this.resumeAt = now + 1050;
  }

  wheel(delta:number, zoom:boolean, now:number) {
    this.resumeAt = now + 1150;
    this.spin = this.glide = 0;
    if (zoom) this.zoom = clamp(this.zoom * Math.exp(-delta*.001), .72, 1.16);
    else this.wheelLeft = clamp(this.wheelLeft + delta*.0016, -1.25, 1.25);
  }

  step(now:number, proximity:number, locked:boolean, reduced:boolean, speed:number) {
    const dt = clamp((now-this.last)/1000,0,.05);
    this.last = now;
    if (this.dragging) return;
    // Explicit wheel input remains usable with keyboard focus or reduced motion.
    const ease = reduced ? 1 : 1-Math.exp(-dt/.082);
    const turn = Math.abs(this.wheelLeft)<.0001 ? this.wheelLeft : this.wheelLeft*ease;
    this.angle += turn;
    this.wheelLeft -= turn;
    this.scale += (this.zoom-this.scale)*ease;
    if (Math.abs(this.scale-this.zoom)<.0001) this.scale=this.zoom;
    if (locked || reduced) {
      this.spin = this.glide = 0;
      this.resumeAt = now + 550;
      return;
    }
    const goal = now <= this.resumeAt ? 0 : .072 * speed * (1-proximity);
    this.spin += (goal-this.spin)*(1-Math.exp(-dt/(goal > this.spin ? .44 : .105)));
    if (Math.abs(this.spin)<.0001 && !goal) this.spin=0;
    const fall = Math.exp(-dt/.235);
    this.angle += this.spin*dt + this.glide*.235*(1-fall);
    this.glide *= fall;
    if (Math.abs(this.glide)<.001) this.glide=0;
  }
}
