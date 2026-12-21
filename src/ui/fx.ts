interface Dot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  glow: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

interface Ring {
  x: number;
  y: number;
  r: number;
  life: number;
  color: string;
}

const LINK_DIST = 150;

/** Background canvas: a drifting network that gets faster and brighter as the combo grows. */
export class Fx {
  /** 0 to 1. The screen in charge sets it from the combo. */
  energy = 0;
  private g: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private shown = 0;
  private flashAlpha = 0;
  private flashColor = '#fff';
  private dots: Dot[] = [];
  private sparks: Spark[] = [];
  private rings: Ring[] = [];

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  burst(x: number, y: number, color: string, count = 20): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 120 + Math.random() * 380;
      this.sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 80, life: 1, color });
    }
    this.rings.push({ x, y, r: 10, life: 1, color });
    for (const dot of this.dots) {
      if (Math.hypot(dot.x - x, dot.y - y) < 320) dot.glow = 1;
    }
  }

  flash(color: string, strength = 0.25): void {
    this.flashColor = color;
    this.flashAlpha = strength;
  }

  frame(dt: number): void {
    const { g, w, h } = this;
    this.shown += (this.energy - this.shown) * Math.min(1, dt * 3);
    const e = this.shown;
    // Cyan when calm, shifting through violet to hot pink at full combo.
    const hue = 190 + e * 140;
    g.clearRect(0, 0, w, h);

    const speed = 1 + e * 4;
    for (const dot of this.dots) {
      dot.x += dot.vx * dt * speed;
      dot.y += dot.vy * dt * speed;
      if (dot.x < -20) dot.x = w + 20;
      if (dot.x > w + 20) dot.x = -20;
      if (dot.y < -20) dot.y = h + 20;
      if (dot.y > h + 20) dot.y = -20;
      dot.glow = Math.max(0, dot.glow - dt * 1.5);
      if (Math.random() < dt * e * 0.6) dot.glow = 1;
    }

    g.lineWidth = 1;
    for (let i = 0; i < this.dots.length; i++) {
      const a = this.dots[i];
      for (let j = i + 1; j < this.dots.length; j++) {
        const b = this.dots[j];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist > LINK_DIST) continue;
        const alpha = (1 - dist / LINK_DIST) * (0.07 + e * 0.15 + Math.max(a.glow, b.glow) * 0.5);
        g.strokeStyle = 'hsla(' + hue + ', 90%, 65%, ' + alpha + ')';
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
    }
    for (const dot of this.dots) {
      g.fillStyle = 'hsla(' + hue + ', 90%, ' + (60 + dot.glow * 30) + '%, ' + (0.35 + dot.glow * 0.65) + ')';
      g.beginPath();
      g.arc(dot.x, dot.y, 1.6 + dot.glow * 2.5, 0, Math.PI * 2);
      g.fill();
    }

    this.rings = this.rings.filter((ring) => ring.life > 0);
    for (const ring of this.rings) {
      ring.r += dt * 520;
      ring.life -= dt * 1.8;
      g.globalAlpha = Math.max(0, ring.life) * 0.7;
      g.strokeStyle = ring.color;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      g.stroke();
    }
    this.sparks = this.sparks.filter((spark) => spark.life > 0);
    for (const spark of this.sparks) {
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      spark.vy += 600 * dt;
      spark.life -= dt * 1.6;
      g.globalAlpha = Math.max(0, spark.life);
      g.fillStyle = spark.color;
      g.fillRect(spark.x - 2, spark.y - 2, 4, 4);
    }
    g.globalAlpha = 1;

    if (this.flashAlpha > 0.005) {
      g.globalAlpha = this.flashAlpha;
      g.fillStyle = this.flashColor;
      g.fillRect(0, 0, w, h);
      g.globalAlpha = 1;
      this.flashAlpha *= Math.pow(0.002, dt);
    }
  }

  private resize(): void {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = this.w * ratio;
    this.canvas.height = this.h * ratio;
    this.g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const wanted = Math.min(90, Math.round((this.w * this.h) / 16000));
    this.dots = Array.from({ length: wanted }, () => ({
      x: Math.random() * this.w,
      y: Math.random() * this.h,
      vx: (Math.random() - 0.5) * 16,
      vy: (Math.random() - 0.5) * 16,
      glow: 0,
    }));
  }
}
