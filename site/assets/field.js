/* The field behind the search: a fund's holdings as a landscape of short dashes.
   The holdings are laid out as the treemap on the fund page lays them out (area =
   weight) and each tile is raised by its weight, so the largest holdings are the
   hills. On the home page the field is the fund in <canvas data-fund>; on a fund
   page it is that fund. The field drifts and breathes slowly, the camera follows
   the mouse a little, every dash points at the cursor and the field parts around
   it. Drawn once, without motion, under prefers-reduced-motion; paused when it
   is off screen or the tab is hidden. Canvas 2D, no libraries. */
(() => {
  "use strict";

  const LEVELS = 10;
  const MAX_TILES = 400;

  /** A CSS custom property's colour as [r, g, b]. */
  function rgb(el, name) {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    probe.style.display = "none";
    el.append(probe);
    const m = getComputedStyle(probe).color.match(/[\d.]+/g) || ["0", "0", "0"];
    probe.remove();
    return [Number(m[0]), Number(m[1]), Number(m[2])];
  }

  /**
   * Heights on a cols x rows grid: the weights as a squarified treemap over the
   * field's footprint (3 x 1.1 world units), each tile raised by the square root of
   * its weight relative to the largest, with a shallow groove along tile edges and
   * one light blur, so the tiles read as plateaus rather than steps.
   */
  function heightmap(weights, cols, rows, squarify) {
    const out = new Float32Array(cols * rows);
    const items = weights.filter((v) => v > 0 && Number.isFinite(v)).sort((a, b) => b - a).slice(0, MAX_TILES).map((value) => ({ value }));
    if (!items.length || !squarify) return out;
    const W = 3, H = 1.1;
    const max = items[0].value;
    const tile = new Int32Array(cols * rows).fill(-1);
    squarify(items, 0, 0, W, H).forEach((r, k) => {
      const hgt = Math.sqrt(r.item.value / max);
      const c0 = Math.max(0, Math.ceil((r.x / W) * (cols - 1) - 1e-9));
      const c1 = Math.min(cols - 1, Math.floor(((r.x + r.w) / W) * (cols - 1) + 1e-9));
      const r0 = Math.max(0, Math.ceil((r.y / H) * (rows - 1) - 1e-9));
      const r1 = Math.min(rows - 1, Math.floor(((r.y + r.h) / H) * (rows - 1) + 1e-9));
      for (let rr = r0; rr <= r1; rr++) for (let c = c0; c <= c1; c++) {
        out[rr * cols + c] = hgt;
        tile[rr * cols + c] = k;
      }
    });
    // Grooves where one tile meets another, so the treemap's structure shows.
    const g = Float32Array.from(out);
    for (let rr = 0; rr < rows; rr++) for (let c = 0; c < cols; c++) {
      const i = rr * cols + c, t = tile[i];
      const edge = (c + 1 < cols && tile[i + 1] !== t) || (rr + 1 < rows && tile[i + cols] !== t);
      if (edge) g[i] *= 0.55;
    }
    // One 3 x 3 blur.
    for (let rr = 0; rr < rows; rr++) for (let c = 0; c < cols; c++) {
      let s = 0, n = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const r2 = rr + dr, c2 = c + dc;
        if (r2 < 0 || r2 >= rows || c2 < 0 || c2 >= cols) continue;
        const wt = dr === 0 && dc === 0 ? 2 : 1;
        s += g[r2 * cols + c2] * wt;
        n += wt;
      }
      out[rr * cols + c] = s / n;
    }
    return out;
  }

  /**
   * Start the field on `canvas`. Returns { setWeights(weights), destroy() };
   * nothing is drawn until the first setWeights.
   */
  function start(canvas, opts = {}) {
    const ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx) return { setWeights() {}, destroy() {} };
    const squarify = window.OpenbasketTreemap && window.OpenbasketTreemap.squarify;
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const rows = opts.rows || 34;
    let cols = 120;
    let weights = [];
    let target = new Float32Array(0), cur = new Float32Array(0);
    let shown = 0; // fades the field in once data is there
    let ink = rgb(canvas, "--ink"), data = rgb(canvas, "--data"), w = 0, h = 0, dpr = 1;
    const buckets = Array.from({ length: LEVELS * 2 }, () => []);
    let mx = -9999, my = -9999, sx = -9999, sy = -9999, push = 0, lastMove = 0;
    let yawT = 0, pitchT = 0, yaw = -0.3, pitch = 0.6, raf = 0, visible = true;
    const t0 = performance.now();

    const rebuild = () => {
      target = heightmap(weights, cols, rows, squarify);
      if (cur.length !== target.length || calm.matches) cur = Float32Array.from(target);
    };

    const size = () => {
      dpr = Math.min(2, devicePixelRatio || 1);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const want = Math.max(60, Math.min(160, Math.round(w / 9)));
      if (want !== cols) {
        cols = want;
        cur = new Float32Array(0);
        rebuild();
      }
      ink = rgb(canvas, "--ink");
      data = rgb(canvas, "--data");
    };

    /** Height at fractional column x (mirrored, so a drifting field has no seam) and row r. */
    const at = (x, r) => {
      const n = 2 * cols;
      let u = ((x % n) + n) % n;
      if (u > cols - 1) u = Math.max(0, n - 1 - u);
      const i = Math.floor(u), k = u - i, j = Math.min(cols - 1, i + 1);
      return cur[r * cols + i] * (1 - k) + cur[r * cols + j] * k;
    };

    const draw = (now) => {
      raf = 0;
      if (!cur.length) return;
      const still = calm.matches;
      const t = still ? 0 : (now - t0) / 1000;
      // Ease towards a new fund's heights and fade in the first time.
      let moving = false;
      if (!still) {
        for (let i = 0; i < cur.length; i++) {
          const d = target[i] - cur[i];
          if (Math.abs(d) > 0.002) { cur[i] += d * 0.06; moving = true; } else cur[i] = target[i];
        }
      }
      shown = still ? 1 : Math.min(1, shown + 0.025);
      const flow = t * 0.9;
      const baseYaw = still ? -0.3 : -0.3 + 0.14 * Math.sin(t * 0.11);
      const basePitch = still ? 0.6 : 0.6 + 0.06 * Math.sin(t * 0.08 + 1);
      yaw += (baseYaw + yawT - yaw) * 0.05;
      pitch += (basePitch + pitchT - pitch) * 0.05;
      const cy = Math.cos(yaw), sy0 = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      push += ((!still && now - lastMove < 1800 ? 1 : 0) - push) * 0.06;
      // The hole sits exactly under the pointer (it used to ease after it and trail behind).
      if (mx > -9000) { sx = mx; sy = my; }
      const R = Math.max(110, Math.min(w, h) * 0.34);
      const lens = R * 0.22 * push;
      const scale = Math.min(w * 0.95, h * 2.3), fov = 2.6;
      // On a phone the text fills the width, so the field sits lower and lighter.
      const narrow = w < 600;
      const cx0 = w * (narrow ? 0.5 : opts.centerX || 0.5), cy0 = h * (narrow ? 0.86 : opts.centerY || 0.62);
      const alpha = (opts.alpha || 1) * (narrow ? 0.7 : 1) * shown;
      ctx.clearRect(0, 0, w, h);
      for (const b of buckets) b.length = 0;
      for (let r = rows - 1; r >= 0; r--) {
        const z0 = (r / (rows - 1)) * 1.1 - 0.35;
        for (let c = 0; c < cols; c++) {
          const x0 = (c / (cols - 1)) * 3 - 1.5;
          const base = at(c + flow, r);
          // A slow swell across the field: it breathes, the data stays the data.
          const hh = base * (1 + 0.2 * Math.sin(t * 0.55 + c * 0.09 + r * 0.21));
          const y0 = -hh * 0.7;
          const x1 = x0 * cy - z0 * sy0, z1 = x0 * sy0 + z0 * cy;
          const y2 = y0 * cp - z1 * sp, z2 = y0 * sp + z1 * cp + fov;
          if (z2 <= 0.2) continue;
          let px = cx0 + (x1 / z2) * scale, py = cy0 + (y2 / z2) * scale;
          let dx = sx - px, dy = sy - py;
          let d = Math.sqrt(dx * dx + dy * dy) || 1;
          if (lens > 0.5 && d < R) {
            const q = 1 - d / R, k = q * q * (3 - 2 * q);
            px -= (dx / d) * lens * k;
            py -= (dy / d) * lens * k + lens * 0.35 * k;
            dx = sx - px; dy = sy - py; d = Math.sqrt(dx * dx + dy * dy) || 1;
          }
          if (px < -6 || px > w + 6 || py < -6 || py > h + 6) continue;
          const depth = Math.min(1, Math.max(0, (z2 - fov + 1.2) / 2.4));
          const len = (2.6 - depth * 1.4) * (0.8 + hh * 0.9);
          const a = (0.16 + (1 - depth) * 0.5) * (0.5 + hh * 0.75) * alpha;
          const ux = sx > -9000 ? dx / d : 1, uy = sx > -9000 ? dy / d : 0;
          const lvl = Math.min(LEVELS - 1, Math.round(Math.min(1, a) * (LEVELS - 1)));
          const bk = buckets[(base > 0.3 ? LEVELS : 0) + lvl];
          bk.push(px - ux * len * 0.5, py - uy * len * 0.5, px + ux * len * 0.5, py + uy * len * 0.5);
        }
      }
      ctx.lineCap = "round";
      ctx.lineWidth = 1.25;
      for (let b = 0; b < buckets.length; b++) {
        const bk = buckets[b];
        if (!bk.length) continue;
        const col = b >= LEVELS ? data : ink, al = ((b % LEVELS) + 0.5) / LEVELS;
        ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${al.toFixed(3)})`;
        ctx.beginPath();
        for (let k = 0; k < bk.length; k += 4) { ctx.moveTo(bk[k], bk[k + 1]); ctx.lineTo(bk[k + 2], bk[k + 3]); }
        ctx.stroke();
      }
      if (!still && visible && !document.hidden) raf = requestAnimationFrame(draw);
      else if (still && moving) raf = requestAnimationFrame(draw);
    };

    const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
    let cx = null, cy = 0; // last pointer position in the viewport
  const onScroll = () => {
    if (cx === null || mx < -9000) return;
    const r = canvas.getBoundingClientRect();
    mx = cx - r.left; my = cy - r.top; // page scrolled under a still mouse: keep the hole under it
  };
  const onMove = (e) => {
    cx = e.clientX; cy = e.clientY;
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      mx = e.clientX - r.left;
      my = e.clientY - r.top;
      yawT = (mx / r.width - 0.5) * 0.3;
      pitchT = (Math.max(0, Math.min(1, my / r.height)) - 0.5) * 0.1;
      lastMove = performance.now();
    };
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => { size(); kick(); }) : null;
    if (ro) ro.observe(canvas);
    const io = typeof IntersectionObserver === "function"
      ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); }) : null;
    if (io) io.observe(canvas);
    calm.addEventListener("change", kick);
    document.addEventListener("visibilitychange", kick);
    addEventListener("pointermove", onMove, { passive: true });
  addEventListener("scroll", onScroll, { passive: true });
    size();

    return {
      setWeights(next) {
        weights = (next || []).slice();
        rebuild();
        kick();
      },
      destroy() {
        cancelAnimationFrame(raf);
        if (ro) ro.disconnect();
        if (io) io.disconnect();
        calm.removeEventListener("change", kick);
        document.removeEventListener("visibilitychange", kick);
        removeEventListener("pointermove", onMove); removeEventListener("scroll", onScroll);
      },
    };
  }

  /** Positive weights of a fund file: its rows, or for a fund without rows its sector split. */
  function weightsOf(f) {
    if (!f) return [];
    const fields = f.fields || [];
    const wi = fields.indexOf("weight_pct");
    const rows = Array.isArray(f.constituents) ? f.constituents : [];
    const ws = wi >= 0 ? rows.map((r) => Number(r[wi])).filter((v) => v > 0) : [];
    if (ws.length >= 3) return ws;
    const b = f.breakdowns || {};
    const split = b.sector || (b.own && b.own.sector) || [];
    return split.filter((p) => p[0] !== "Unresolved").map((p) => Number(p[1])).filter((v) => v > 0);
  }

  window.OpenbasketField = { start, weightsOf, heightmap };
})();
