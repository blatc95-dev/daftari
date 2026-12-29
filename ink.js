/* ink.js — turns pencil points into smooth, pressure-shaped strokes (built on perfect-freehand) */
(function () {
  const f = n => Math.round(n * 10) / 10;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

  // closed outline → SVG path with quadratic curves through the midpoints
  function outlineToPath(pts) {
    const n = pts.length;
    if (n < 4) return '';
    let a = pts[0], b = pts[1]; const c = pts[2];
    let d = `M${f(a[0])},${f(a[1])}Q${f(b[0])},${f(b[1])} ${f((b[0] + c[0]) / 2)},${f((b[1] + c[1]) / 2)}T`;
    for (let i = 2; i < n - 1; i++) { a = pts[i]; b = pts[i + 1]; d += `${f((a[0] + b[0]) / 2)},${f((a[1] + b[1]) / 2)} `; }
    return d + 'Z';
  }

  // flat [x, y, pressure(0-100), …] → [[x, y, p(0-1)], …], dropping repeated points
  function toPoints(flat, map) {
    const out = []; let lx = NaN, ly = NaN;
    for (let i = 0; i + 1 < flat.length; i += 3) {
      let x = flat[i], y = flat[i + 1];
      if (map) { const m = map(x, y); x = m[0]; y = m[1]; }
      if (x === lx && y === ly) continue;
      lx = x; ly = y; out.push([x, y, Math.max(0.05, Math.min(1, (flat[i + 2] || 50) / 100))]);
    }
    return out;
  }
  // a mouse or finger gives no real pressure: let the speed shape the line instead
  function simulated(flat) { for (let i = 2; i < flat.length; i += 3) if (flat[i] !== 50) return false; return true; }

  function penPath(points, size, opts) {
    opts = opts || {};
    if (!points.length) return '';
    if (points.length === 1 || !window.PF) {
      const p = points[0], r = Math.max(0.5, size * (0.35 + 0.65 * (opts.simulate ? 0.5 : p[2])) / 2);
      if (points.length === 1) return `M${f(p[0] - r)},${f(p[1])}a${f(r)},${f(r)} 0 1,0 ${f(r * 2)},0a${f(r)},${f(r)} 0 1,0 ${f(-r * 2)},0Z`;
    }
    const sim = !!opts.simulate;
    const out = window.PF.getStroke(points, {
      size,
      thinning: sim ? 0.55 : 0.62,
      smoothing: 0.6,
      streamline: opts.live ? 0.28 : 0.42,
      simulatePressure: sim,
      easing: t => Math.sin((t * Math.PI) / 2),
      start: { taper: 0, cap: true },
      end: { taper: 0, cap: true },
      last: !opts.live,
    });
    return outlineToPath(out);
  }

  // highlighter: an even, round-capped band that follows the hand smoothly
  function linePath(points) {
    if (!points.length) return '';
    if (points.length === 1) { const p = points[0]; return `M${f(p[0])},${f(p[1])}L${f(p[0] + 0.1)},${f(p[1])}`; }
    // light smoothing of the raw points, then curves through midpoints
    const sm = points.map((p, i) => { const a = points[Math.max(0, i - 1)], c = points[Math.min(points.length - 1, i + 1)]; return [(a[0] + 2 * p[0] + c[0]) / 4, (a[1] + 2 * p[1] + c[1]) / 4]; });
    let d = `M${f(sm[0][0])},${f(sm[0][1])}`;
    for (let i = 1; i < sm.length - 1; i++) { const m = mid(sm[i], sm[i + 1]); d += `Q${f(sm[i][0])},${f(sm[i][1])} ${f(m[0])},${f(m[1])}`; }
    const last = sm[sm.length - 1]; return d + `L${f(last[0])},${f(last[1])}`;
  }

  window.Ink = { toPoints, simulated, penPath, linePath };
})();
