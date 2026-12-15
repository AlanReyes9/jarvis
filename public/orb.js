// Reactor de Jarvis: anillos concéntricos con bobinas, marcas giratorias y un núcleo
// luminoso. Reacciona al estado (body[data-state] = idle | listening | thinking | speaking).
(() => {
  const canvas = document.getElementById("orbCanvas");
  const ctx = canvas.getContext("2d");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TAU = Math.PI * 2;

  // Parámetros por estado: velocidad de giro, brillo y pulso del núcleo.
  const STATES = {
    idle:      { spin: 0.12, glow: 0.55, pulse: 0.04, rate: 0.8, hue: 190 },
    listening: { spin: 0.35, glow: 0.85, pulse: 0.1,  rate: 2.2, hue: 180 },
    thinking:  { spin: 1.6,  glow: 0.75, pulse: 0.06, rate: 1.6, hue: 195 },
    speaking:  { spin: 0.5,  glow: 1.0,  pulse: 0.16, rate: 4.0, hue: 188 },
  };
  const cur = { ...STATES.idle };
  let rot = 0;     // giro acumulado
  let beat = 0;    // fase del latido
  let energy = 0;  // nivel irregular al hablar/escuchar (simula la voz)
  let last = performance.now();

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.round((canvas.clientWidth || 400) * dpr);
    if (canvas.width !== size) { canvas.width = size; canvas.height = size; }
  }

  const color = (a, l = 62) => `hsla(${cur.hue}, 100%, ${l}%, ${a})`;

  function ring(cx, cy, r, width, alpha, dash = null, offset = 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.lineWidth = width;
    ctx.strokeStyle = color(alpha);
    if (dash) { ctx.setLineDash(dash); ctx.lineDashOffset = offset; }
    ctx.stroke();
    ctx.restore();
  }

  function arc(cx, cy, r, from, to, width, alpha) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, from, to);
    ctx.lineWidth = width;
    ctx.strokeStyle = color(alpha);
    ctx.stroke();
  }

  function ticks(cx, cy, r1, r2, count, width, alpha, angle, every = 0) {
    ctx.save();
    ctx.strokeStyle = color(alpha);
    for (let i = 0; i < count; i++) {
      const a = angle + (i / count) * TAU;
      const long = every && i % every === 0;
      const ri = long ? r1 - (r2 - r1) * 0.8 : r1;
      ctx.lineWidth = long ? width * 1.6 : width;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * ri, cy + Math.sin(a) * ri);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Bobinas trapezoidales del anillo intermedio.
  function coils(cx, cy, rIn, rOut, count, angle, alpha) {
    const gap = 0.06;
    for (let i = 0; i < count; i++) {
      const a0 = angle + (i / count) * TAU + gap;
      const a1 = angle + ((i + 1) / count) * TAU - gap;
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, a0, a1);
      ctx.arc(cx, cy, rIn, a1 - 0.04, a0 + 0.04, true);
      ctx.closePath();
      const g = ctx.createRadialGradient(cx, cy, rIn, cx, cy, rOut);
      g.addColorStop(0, color(alpha * 0.95, 70));
      g.addColorStop(1, color(alpha * 0.35, 45));
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = color(alpha * 0.9, 75);
      ctx.stroke();
    }
  }

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const state = document.body.dataset.state;
    const target = STATES[state] || STATES.idle;
    for (const k in cur) cur[k] += (target[k] - cur[k]) * Math.min(dt * 3, 1);

    if (state === "speaking" || state === "listening") {
      const goal = Math.random() < 0.18 ? 0.3 + Math.random() * 0.7 : energy * 0.92;
      energy += (goal - energy) * 0.35;
    } else {
      energy *= 0.9;
    }
    rot += dt * cur.spin;
    beat += dt * cur.rate;

    resize();
    const w = canvas.width;
    const cx = w / 2;
    const cy = w / 2;
    const R = w * 0.46; // radio exterior
    const u = w / 400;  // unidad para grosores
    const pulse = 1 + Math.sin(beat * TAU) * cur.pulse * 0.5 + energy * cur.pulse;
    ctx.clearRect(0, 0, w, w);

    // Resplandor de fondo
    const halo = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.05);
    halo.addColorStop(0, color(0.35 * cur.glow * pulse, 60));
    halo.addColorStop(0.45, color(0.1 * cur.glow, 50));
    halo.addColorStop(1, color(0, 40));
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, w);

    ctx.lineCap = "butt";

    // Anillo exterior: marcas finas de escala y arcos de lectura
    ticks(cx, cy, R * 0.955, R, 120, 1 * u, 0.35, rot * 0.25, 10);
    arc(cx, cy, R * 0.92, rot * -0.6, rot * -0.6 + TAU * 0.18, 3 * u, 0.7);
    arc(cx, cy, R * 0.92, rot * -0.6 + Math.PI, rot * -0.6 + Math.PI + TAU * 0.08, 3 * u, 0.5);
    ring(cx, cy, R * 0.88, 1 * u, 0.3);

    // Anillo segmentado que gira en sentido contrario
    ring(cx, cy, R * 0.83, 6 * u, 0.55, [14 * u, 7 * u], -rot * 60 * u);

    // Bobinas
    coils(cx, cy, R * 0.52, R * 0.76, 10, rot * 0.3, 0.75 * cur.glow + 0.2 * energy);
    ring(cx, cy, R * 0.78, 1.5 * u, 0.6);
    ring(cx, cy, R * 0.5, 1.5 * u, 0.6);

    // Anillo interior brillante
    ring(cx, cy, R * 0.44 * pulse, 4 * u, 0.85);
    ticks(cx, cy, R * 0.36, R * 0.41, 36, 1.5 * u, 0.5, -rot * 0.8);

    // Núcleo
    const coreR = R * 0.34 * pulse;
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
    core.addColorStop(0, "rgba(255,255,255,1)");
    core.addColorStop(0.35, color(0.95, 85));
    core.addColorStop(0.7, color(0.55 * cur.glow, 60));
    core.addColorStop(1, color(0, 50));
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR, 0, TAU);
    ctx.fill();

    // Triángulo interior característico
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-Math.PI / 2 + rot * 0.05);
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      ctx.lineTo(Math.cos(a) * R * 0.24, Math.sin(a) * R * 0.24);
    }
    ctx.closePath();
    ctx.lineWidth = 3 * u;
    ctx.strokeStyle = `rgba(255,255,255,${0.35 + 0.4 * cur.glow})`;
    ctx.stroke();
    ctx.restore();

    if (!reduced) requestAnimationFrame(frame);
  }

  if (reduced) {
    new ResizeObserver(() => frame(performance.now())).observe(canvas);
    new MutationObserver(() => { last = performance.now(); frame(last); })
      .observe(document.body, { attributes: true, attributeFilter: ["data-state"] });
    frame(performance.now());
  } else {
    requestAnimationFrame(frame);
  }
})();
