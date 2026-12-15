// Orbe de voz: una esfera fluida que cambia según el estado de Jarvis
// (body[data-state] = idle | listening | thinking | speaking).
(() => {
  const canvas = document.getElementById("orbCanvas");
  const ctx = canvas.getContext("2d");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const STATES = {
    idle:      { amp: 0.035, speed: 0.35, glow: 0.35, spin: 0.05 },
    listening: { amp: 0.11,  speed: 1.4,  glow: 0.75, spin: 0.15 },
    thinking:  { amp: 0.06,  speed: 0.9,  glow: 0.55, spin: 1.2 },
    speaking:  { amp: 0.14,  speed: 2.2,  glow: 0.9,  spin: 0.3 },
  };
  const cur = { ...STATES.idle };
  let energy = 0; // pulso irregular al hablar o escuchar
  let t = 0;
  let last = performance.now();

  // Ajustar la resolución dentro del propio fotograma (si se hace en el
  // ResizeObserver, el lienzo se borra después de dibujar y el orbe parpadea).
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.round((canvas.clientWidth || 240) * dpr);
    if (canvas.width !== size) {
      canvas.width = size;
      canvas.height = size;
    }
  }

  function blobPath(cx, cy, r, amp, phase, lobes) {
    ctx.beginPath();
    const steps = 120;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const d =
        Math.sin(a * lobes + phase) * 0.5 +
        Math.sin(a * (lobes + 2) - phase * 1.3) * 0.3 +
        Math.sin(a * 2 + phase * 0.7) * 0.2;
      const rr = r * (1 + amp * d);
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
  }

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const target = STATES[document.body.dataset.state] || STATES.idle;
    for (const k in cur) cur[k] += (target[k] - cur[k]) * Math.min(dt * 4, 1);

    const st = document.body.dataset.state;
    if (st === "speaking" || st === "listening") {
      energy += ((Math.random() < 0.15 ? Math.random() : energy * 0.9) - energy) * 0.3;
    } else {
      energy *= 0.9;
    }
    t += dt * cur.speed;
    resize();

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = w * 0.27 * (1 + energy * 0.08);
    ctx.clearRect(0, 0, w, h);

    // Halo
    const halo = ctx.createRadialGradient(cx, cy, r * 0.6, cx, cy, w * 0.5);
    halo.addColorStop(0, `rgba(90, 200, 250, ${0.22 * cur.glow})`);
    halo.addColorStop(0.5, `rgba(124, 108, 255, ${0.1 * cur.glow})`);
    halo.addColorStop(1, "rgba(124, 108, 255, 0)");
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    // Capas de la esfera
    const rot = t * cur.spin;
    const layers = [
      { scale: 1.06, alpha: 0.25, lobes: 3, off: 0 },
      { scale: 1.0,  alpha: 0.55, lobes: 4, off: 2.1 },
      { scale: 0.92, alpha: 0.9,  lobes: 5, off: 4.2 },
    ];
    for (const L of layers) {
      const g = ctx.createLinearGradient(
        cx + Math.cos(rot) * r, cy + Math.sin(rot) * r,
        cx - Math.cos(rot) * r, cy - Math.sin(rot) * r,
      );
      g.addColorStop(0, `rgba(90, 200, 250, ${L.alpha})`);
      g.addColorStop(1, `rgba(124, 108, 255, ${L.alpha})`);
      ctx.fillStyle = g;
      blobPath(cx, cy, r * L.scale, cur.amp * (1 + energy * 1.5), t * 2 + L.off, L.lobes);
      ctx.fill();
    }

    // Brillo interior
    const core = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, 0, cx, cy, r);
    core.addColorStop(0, "rgba(255, 255, 255, 0.55)");
    core.addColorStop(0.35, "rgba(255, 255, 255, 0.08)");
    core.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = core;
    blobPath(cx, cy, r * 0.92, cur.amp * 0.6, t * 2, 5);
    ctx.fill();

    if (!reduced) requestAnimationFrame(frame);
  }

  resize();
  if (reduced) {
    // Sin animación: redibujar solo al cambiar de estado.
    new ResizeObserver(() => frame(performance.now())).observe(canvas);
    new MutationObserver(() => { last = performance.now(); frame(last); })
      .observe(document.body, { attributes: true, attributeFilter: ["data-state"] });
    frame(performance.now());
  } else {
    requestAnimationFrame(frame);
  }
})();
