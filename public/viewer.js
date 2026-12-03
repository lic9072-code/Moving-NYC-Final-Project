// Pan-and-zoom map viewer. Map coordinates are fractions of the map's width (x) and height (y).
// Zoom 1 means the whole map fits in the viewer.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

export class MapViewer {
  constructor(root, { src, aspect, maxZoom = 10 }) {
    Object.assign(this, { root, aspect, maxZoom, z: 1, cx: 0.5, cy: 0.5, marks: new Set(), onClick: null, onMove: null, onView: null, enabled: true });
    this.img = h('img', { class: 'map-img', alt: '', draggable: 'false' });
    this.layer = h('div', { class: 'map-layer' });
    this.controls = h('div', { class: 'map-controls' },
      h('button', { type: 'button', title: 'Zoom in (+)', 'aria-label': 'Zoom in', onclick: () => this.zoomBy(1.6) }, '+'),
      h('button', { type: 'button', title: 'Zoom out (−)', 'aria-label': 'Zoom out', onclick: () => this.zoomBy(1 / 1.6) }, '−'),
      h('button', { type: 'button', class: 'wide', title: 'Show the whole map (0)', onclick: () => this.flyTo(1, 0.5, 0.5) }, 'Whole map'));
    this.zoomLabel = h('div', { class: 'map-zoom' });
    root.append(this.img, this.layer, this.controls, this.zoomLabel);
    this.ready = new Promise((resolve, reject) => {
      this.img.onload = () => (this.img.decode ? this.img.decode().catch(() => {}) : Promise.resolve()).then(resolve);
      this.img.onerror = () => reject(Error('The map image could not be loaded.'));
      this.img.src = src;
    });
    this.bind();
    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(root);
    this.layout();
  }

  get size() {
    const vw = this.root.clientWidth, vh = this.root.clientHeight;
    const fitH = Math.min(vh, vw / this.aspect), fitW = fitH * this.aspect;
    return { vw, vh, W: fitW * this.z, H: fitH * this.z, fitW, fitH };
  }
  toScreen(x, y) { const s = this.size; return [s.vw / 2 + (x - this.cx) * s.W, s.vh / 2 + (y - this.cy) * s.H]; }
  toMap(sx, sy) { const s = this.size; return [this.cx + (sx - s.vw / 2) / s.W, this.cy + (sy - s.vh / 2) / s.H]; }
  local(e) { const r = this.root.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  setView(z, cx, cy, quiet) {
    this.z = Math.max(1, Math.min(this.maxZoom, z));
    const { vw, vh, W, H } = this.size;
    const mx = Math.min(0.5, vw / (2 * W)), my = Math.min(0.5, vh / (2 * H));   // keep the map filling the viewer
    this.cx = Math.max(mx, Math.min(1 - mx, cx));
    this.cy = Math.max(my, Math.min(1 - my, cy));
    this.layout();
    if (!quiet) this.changed();
  }
  changed() {
    clearTimeout(this.viewTimer);
    this.viewTimer = setTimeout(() => this.onView?.(this.z, this.cx, this.cy), 180);
  }
  zoomAt(sx, sy, factor) {
    const [mx, my] = this.toMap(sx, sy);
    const z = Math.max(1, Math.min(this.maxZoom, this.z * factor));
    const { vw, vh, fitW, fitH } = this.size;
    this.setView(z, mx - (sx - vw / 2) / (fitW * z), my - (sy - vh / 2) / (fitH * z));
  }
  zoomBy(factor) { this.flyTo(this.z * factor, this.cx, this.cy, 180); }
  flyTo(z, cx, cy, ms = 420) {
    cancelAnimationFrame(this.raf);
    z = Math.max(1, Math.min(this.maxZoom, z));
    const a = { z: this.z, cx: this.cx, cy: this.cy }, t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      // interpolate zoom geometrically so the motion feels even
      this.setView(a.z * Math.pow(z / a.z, e), a.cx + (cx - a.cx) * e, a.cy + (cy - a.cy) * e, k < 1);
      if (k < 1) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  layout() {
    const { vw, vh, W, H } = this.size;
    if (!vw || !vh) return;
    const s = this.img.style;
    s.width = W + 'px'; s.height = H + 'px';
    s.transform = `translate(${vw / 2 - this.cx * W}px, ${vh / 2 - this.cy * H}px)`;
    this.zoomLabel.textContent = Math.round(this.z * 100) + '%';
    for (const m of this.marks) this.place(m);
  }

  // ---- marks: label outlines, tags and click pings, all anchored to map coordinates ----
  place(m) {
    const { W, H } = this.size;
    let top = Infinity, left = Infinity, right = -Infinity;
    for (const b of m.boxes) {
      const [x0, y0, x1, y1, hh] = b.seg;
      const [ax, ay] = this.toScreen(x0, y0), [bx, by] = this.toScreen(x1, y1);
      const len = Math.hypot(bx - ax, by - ay), half = hh * W + 4;
      b.el.style.width = len + 2 * half + 'px'; b.el.style.height = 2 * half + 'px';
      b.el.style.transform = `translate(${(ax + bx) / 2}px, ${(ay + by) / 2}px) rotate(${Math.atan2(by - ay, bx - ax)}rad) translate(-50%, -50%)`;
      top = Math.min(top, ay - half, by - half); left = Math.min(left, ax, bx); right = Math.max(right, ax, bx);
    }
    if (m.tag) {
      if (!m.boxes.length) { const [px, py] = this.toScreen(m.x, m.y); top = py; left = right = px; }
      m.tag.style.transform = `translate(${(left + right) / 2}px, ${top - 6}px) translate(-50%, -100%)`;
    }
    if (m.dot) { const [px, py] = this.toScreen(m.x, m.y); m.dot.style.transform = `translate(${px}px, ${py}px) translate(-50%, -50%)`; }
    void H;
  }
  // kind: 'good' | 'bad' | 'transfer' | 'reveal'
  mark({ kind, segs = [], label, x, y, ttl }) {
    const m = { kind, x, y, boxes: [], els: [] };
    for (const seg of segs) { const el = h('div', { class: 'mark-box ' + kind }); m.boxes.push({ el, seg }); m.els.push(el); }
    if (label) { m.tag = h('div', { class: 'mark-tag ' + kind }, label); m.els.push(m.tag); }
    this.layer.append(...m.els);
    this.marks.add(m); this.place(m);
    if (ttl) setTimeout(() => this.unmark(m), ttl);
    return m;
  }
  ping(x, y, kind) {
    const m = { x, y, boxes: [], els: [] };
    m.dot = h('div', { class: 'ping ' + kind }); m.els.push(m.dot);
    this.layer.append(m.dot); this.marks.add(m); this.place(m);
    setTimeout(() => this.unmark(m), 900);
  }
  unmark(m) { if (!m) return; m.els.forEach(e => e.remove()); this.marks.delete(m); }
  flash(kind) {
    this.root.classList.remove('flash-good', 'flash-bad'); void this.root.offsetWidth;
    this.root.classList.add('flash-' + kind);
    setTimeout(() => this.root.classList.remove('flash-' + kind), 700);
  }

  bind() {
    const root = this.root;
    let drag = null;
    root.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('.map-controls') || !this.enabled) return;
      cancelAnimationFrame(this.raf);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: this.cx, cy: this.cy, moved: false };
      root.setPointerCapture(e.pointerId);
    });
    root.addEventListener('pointermove', e => {
      if (drag && drag.id === e.pointerId) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) > 5) { drag.moved = true; root.classList.add('dragging'); }
        if (drag.moved) { const { W, H } = this.size; this.setView(this.z, drag.cx - dx / W, drag.cy - dy / H); }
      }
      if (this.onMove) { const [sx, sy] = this.local(e); const [x, y] = this.toMap(sx, sy); this.onMove(x, y); }
    });
    const end = e => {
      if (!drag || drag.id !== e.pointerId) return;
      const wasClick = !drag.moved && e.type === 'pointerup';
      drag = null; root.classList.remove('dragging');
      if (root.hasPointerCapture?.(e.pointerId)) root.releasePointerCapture(e.pointerId);
      if (wasClick && this.enabled && this.onClick) { const [sx, sy] = this.local(e); const [x, y] = this.toMap(sx, sy); this.onClick(x, y); }
    };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
    root.addEventListener('wheel', e => {
      e.preventDefault();
      if (!this.enabled) return;
      cancelAnimationFrame(this.raf);
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const d = Math.max(-150, Math.min(150, e.deltaY * unit));
      const [sx, sy] = this.local(e);
      this.zoomAt(sx, sy, Math.exp(-d * (e.ctrlKey ? 0.012 : 0.0022)));   // ctrlKey = trackpad pinch
    }, { passive: false });
    this.keys = e => {
      if (!this.enabled || !root.isConnected || e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey) return;
      if (e.key === '+' || e.key === '=') this.zoomBy(1.6);
      else if (e.key === '-' || e.key === '_') this.zoomBy(1 / 1.6);
      else if (e.key === '0') this.flyTo(1, 0.5, 0.5);
    };
    document.addEventListener('keydown', this.keys);
  }
  destroy() { this.observer.disconnect(); document.removeEventListener('keydown', this.keys); cancelAnimationFrame(this.raf); clearTimeout(this.viewTimer); }
}

// A point that is certainly on a station's label (complexes can carry more than one label).
export const labelPoint = st => [(st.segs[0][0] + st.segs[0][2]) / 2, (st.segs[0][1] + st.segs[0][3]) / 2];

// Which station label, if any, is at a map position. Labels are stored as line segments with a
// half-height; a click counts if it lands on the label or within a small margin of it.
export function stationAt(map, x, y, zoomWidthPx) {
  const a = map.aspect, tol = Math.max(0.0045, 7 / zoomWidthPx);
  let best = null, bestD = Infinity;
  for (const id in map.stations) {
    for (const [x0, y0, x1, y1, hh] of map.stations[id].segs) {
      const ax = x0, ay = y0 / a, bx = x1, by = y1 / a, px = x, py = y / a;
      const vx = bx - ax, vy = by - ay, len2 = vx * vx + vy * vy;
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2)) : 0;
      const d = Math.max(0, Math.hypot(px - ax - t * vx, py - ay - t * vy) - hh);
      if (d < bestD) { bestD = d; best = id; }
    }
  }
  return bestD <= tol ? best : null;
}
