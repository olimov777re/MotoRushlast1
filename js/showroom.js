/* ==========================================================================
   Showroom: a small software 3D renderer and the vehicle models.

   - Models are built from smooth lofted shells, tubes, tori and boxes.
   - The rasteriser has a z-buffer, per-pixel lighting, a studio environment
     for reflections and fresnel, so paint, glass and chrome look different.
   - Garage: ShowroomView turns a model on a turntable (drag, buttons, auto).
   - Game: Showroom.sprite() pre-renders the player's car for the road view.

   No dependencies; works from disk. Units are metres, +z is the front.
   ========================================================================== */
'use strict';

const Showroom = (() => {
  const TAU = Math.PI * 2;
  const sgn = (v) => (v < 0 ? -1 : 1);
  const pw = (v, p) => sgn(v) * Math.pow(Math.abs(v), p);
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

  /* ------------------------------ Materials ------------------------------ */

  function makeMaterials(color, accent) {
    const m = (c, spec, shin, refl, fres, emis = 0) => ({ c, spec, shin, refl, fres, emis });
    return {
      paint: m(hex(color), 0.9, 90, 0.30, 0.65),
      paint2: m(accent ? hex(accent) : [0.93, 0.94, 0.96], 0.8, 60, 0.26, 0.5),
      glass: m([0.02, 0.05, 0.08], 1, 150, 0.3, 0.8),
      tire: m([0.04, 0.04, 0.045], 0.08, 10, 0.02, 0.1),
      rim: m([0.82, 0.84, 0.88], 1, 110, 0.7, 0.4),
      rimdark: m([0.05, 0.05, 0.06], 0.3, 20, 0.08, 0.2),
      chrome: m([0.9, 0.92, 0.95], 1, 170, 0.9, 0.3),
      black: m([0.025, 0.025, 0.03], 0.4, 30, 0.06, 0.2),
      metal: m([0.34, 0.35, 0.38], 0.8, 55, 0.45, 0.3),
      gold: m([0.78, 0.56, 0.14], 0.9, 70, 0.55, 0.3),
      caliper: m([0.8, 0.05, 0.05], 0.6, 40, 0.12, 0.2),
      head: m([1, 0.96, 0.82], 0.5, 60, 0.3, 0.3, 1.0),
      tail: m([1, 0.06, 0.1], 0.5, 60, 0.2, 0.3, 0.6),
      red: m([1, 0.1, 0.12], 0.5, 60, 0.2, 0.3, 1.0),
      blue: m([0.2, 0.45, 1], 0.5, 60, 0.2, 0.3, 1.0),
      plate: m([0.93, 0.93, 0.9], 0.3, 20, 0.05, 0.1),
    };
  }

  /* -------------------------------- Meshes ------------------------------- */

  class Mesh {
    constructor() { this.p = []; this.n = []; this.i = []; this.m = []; }
    get count() { return this.p.length / 3; }
    vertex(x, y, z, nx = 0, ny = 0, nz = 0) { this.p.push(x, y, z); this.n.push(nx, ny, nz); return this.p.length / 3 - 1; }
    tri(a, b, c, mat) { this.i.push(a, b, c); this.m.push(mat); }
  }

  /** Quads between consecutive rings, with smooth (area-weighted) normals. */
  function ringMesh(mesh, rings, centers, matFn, closeR = false) {
    const R = rings.length, S = rings[0].length, base = mesh.count;
    for (const ring of rings) for (const q of ring) mesh.vertex(q[0], q[1], q[2]);
    const acc = new Float64Array(R * S * 3);
    const bands = closeR ? R : R - 1;
    for (let r = 0; r < bands; r++) {
      const r2 = (r + 1) % R;
      for (let s = 0; s < S; s++) {
        const s2 = (s + 1) % S;
        const a = r * S + s, b = r * S + s2, c = r2 * S + s2, d = r2 * S + s;
        const A = rings[r][s], B = rings[r][s2], C = rings[r2][s2], D = rings[r2][s];
        const qx = (A[0] + B[0] + C[0] + D[0]) / 4, qy = (A[1] + B[1] + C[1] + D[1]) / 4, qz = (A[2] + B[2] + C[2] + D[2]) / 4;
        const k0 = centers[r], k1 = centers[r2];
        const hx = qx - (k0[0] + k1[0]) / 2, hy = qy - (k0[1] + k1[1]) / 2, hz = qz - (k0[2] + k1[2]) / 2;
        const ux = C[0] - A[0], uy = C[1] - A[1], uz = C[2] - A[2];
        const vx = D[0] - B[0], vy = D[1] - B[1], vz = D[2] - B[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        if (nx * hx + ny * hy + nz * hz < 0) { nx = -nx; ny = -ny; nz = -nz; }
        for (const k of [a, b, c, d]) { acc[k * 3] += nx; acc[k * 3 + 1] += ny; acc[k * 3 + 2] += nz; }
        const len = Math.hypot(nx, ny, nz) || 1;
        const mat = matFn(r, s, qx, qy, qz, nx / len, ny / len, nz / len);
        mesh.tri(base + a, base + b, base + c, mat);
        mesh.tri(base + a, base + c, base + d, mat);
      }
    }
    for (let k = 0; k < R * S; k++) {
      const l = Math.hypot(acc[k * 3], acc[k * 3 + 1], acc[k * 3 + 2]) || 1;
      mesh.n[(base + k) * 3] = acc[k * 3] / l;
      mesh.n[(base + k) * 3 + 1] = acc[k * 3 + 1] / l;
      mesh.n[(base + k) * 3 + 2] = acc[k * 3 + 2] / l;
    }
  }

  function capRing(mesh, ring, center, nx, ny, nz, mat) {
    const c = mesh.vertex(center[0], center[1], center[2], nx, ny, nz);
    const ids = ring.map((q) => mesh.vertex(q[0], q[1], q[2], nx, ny, nz));
    for (let s = 0; s < ids.length; s++) mesh.tri(c, ids[s], ids[(s + 1) % ids.length], mat);
  }

  /** A shell along z. Stations run rear→front: {z, w (half width), y0, y1, e (boxiness), x}. */
  function loft(mesh, stations, matFn, o = {}) {
    const S = o.sides || 24, rings = [], centers = [];
    for (const st of stations) {
      const e = st.e || o.e || 2.6, ym = (st.y0 + st.y1) / 2, hh = (st.y1 - st.y0) / 2, x0 = st.x || 0, w = Math.max(st.w, 1e-3);
      const ring = [];
      for (let k = 0; k < S; k++) {
        const t = (k / S) * TAU, c = Math.cos(t), s = Math.sin(t);
        ring.push([x0 + w * pw(c, 2 / e), ym + hh * pw(s, 2 / e), st.z]);
      }
      rings.push(ring);
      centers.push([x0, ym, st.z]);
    }
    ringMesh(mesh, rings, centers, matFn);
    if (o.caps !== false) {
      const capMat = o.capMat || matFn(0, 0, 0, 0, 0, 0, 0, 0);
      const f = stations[0], l = stations[stations.length - 1];
      capRing(mesh, rings[0], centers[0], 0, 0, -1, capMat);
      capRing(mesh, rings[rings.length - 1], centers[centers.length - 1], 0, 0, 1, capMat);
    }
  }

  function ellipsoid(mesh, cx, cy, cz, rx, ry, rz, mat, S = 14) {
    const st = [], N = 10;
    for (let i = 0; i <= N; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / N, c = Math.cos(a);
      st.push({ z: cz + rz * Math.sin(a), w: rx * c, y0: cy - ry * c, y1: cy + ry * c, e: 2, x: cx });
    }
    loft(mesh, st, () => mat, { sides: S, caps: false });
  }

  function box(mesh, cx, cy, cz, sx, sy, sz, mat, rx = 0) {
    const h = [sx / 2, sy / 2, sz / 2], cs = Math.cos(rx), sn = Math.sin(rx);
    const rot = (x, y, z) => [cx + x, cy + y * cs - z * sn, cz + y * sn + z * cs];
    const nrot = (x, y, z) => [x, y * cs - z * sn, y * sn + z * cs];
    for (let ax = 0; ax < 3; ax++) {
      for (const sg of [-1, 1]) {
        const u = (ax + 1) % 3, v = (ax + 2) % 3, nv = [0, 0, 0];
        nv[ax] = sg;
        const n = nrot(nv[0], nv[1], nv[2]);
        const ids = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([du, dv]) => {
          const q = [0, 0, 0];
          q[ax] = sg * h[ax]; q[u] = du * h[u]; q[v] = dv * h[v];
          const p = rot(q[0], q[1], q[2]);
          return mesh.vertex(p[0], p[1], p[2], n[0], n[1], n[2]);
        });
        mesh.tri(ids[0], ids[1], ids[2], mat);
        mesh.tri(ids[0], ids[2], ids[3], mat);
      }
    }
  }

  /** A round bar along a polyline. r may be one number or one per point. */
  function tube(mesh, pts, r, mat, S = 10) {
    const rings = [], dirs = [];
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const L = Math.hypot(dx, dy, dz) || 1;
      dx /= L; dy /= L; dz /= L;
      dirs.push([dx, dy, dz]);
      const hlp = Math.abs(dy) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      let ux = dy * hlp[2] - dz * hlp[1], uy = dz * hlp[0] - dx * hlp[2], uz = dx * hlp[1] - dy * hlp[0];
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
      const rad = Array.isArray(r) ? r[i] : r, ring = [];
      for (let k = 0; k < S; k++) {
        const t = (k / S) * TAU, c = Math.cos(t) * rad, s = Math.sin(t) * rad;
        ring.push([p[0] + ux * c + vx * s, p[1] + uy * c + vy * s, p[2] + uz * c + vz * s]);
      }
      rings.push(ring);
    });
    ringMesh(mesh, rings, pts, () => mat);
    const d0 = dirs[0], d1 = dirs[dirs.length - 1];
    capRing(mesh, rings[0], pts[0], -d0[0], -d0[1], -d0[2], mat);
    capRing(mesh, rings[rings.length - 1], pts[pts.length - 1], d1[0], d1[1], d1[2], mat);
  }

  /** Flat disc facing ±x. */
  function disc(mesh, cx, cy, cz, r, side, mat, S = 22) {
    const ring = [];
    for (let k = 0; k < S; k++) { const t = (k / S) * TAU; ring.push([cx, cy + r * Math.cos(t), cz + r * Math.sin(t)]); }
    capRing(mesh, ring, [cx, cy, cz], side, 0, 0, mat);
  }

  /** Donut around the x axis: major radius Rm, half-width a, half-thickness b. */
  function torus(mesh, cx, cy, cz, Rm, a, b, e, mat, N = 32, S = 12) {
    const rings = [], centers = [];
    for (let i = 0; i < N; i++) {
      const f = (i / N) * TAU, cf = Math.cos(f), sf = Math.sin(f), ring = [];
      for (let k = 0; k < S; k++) {
        const t = (k / S) * TAU, ax = a * pw(Math.cos(t), 2 / e), rad = b * pw(Math.sin(t), 2 / e);
        ring.push([cx + ax, cy + (Rm + rad) * cf, cz + (Rm + rad) * sf]);
      }
      rings.push(ring);
      centers.push([cx, cy + Rm * cf, cz + Rm * sf]);
    }
    ringMesh(mesh, rings, centers, () => mat, true);
  }

  /** Tyre, rim, spokes, hub, brake disc and caliper. side: +1/-1, or 0 for both. */
  function wheel(mesh, M, cx, cy, cz, o) {
    const { R, ww, rim, spokes = 5, hubcap = false } = o;
    const th = R - rim;
    torus(mesh, cx, cy, cz, R - th / 2, ww / 2, th / 2, 2.8, M.tire, 32, 12);
    disc(mesh, cx, cy, cz, rim * 0.98, 1, M.rimdark);
    disc(mesh, cx, cy, cz, rim * 0.98, -1, M.rimdark);
    for (const side of o.side ? [o.side] : [-1, 1]) {
      const xo = cx + side * (ww / 2 - 0.02);
      torus(mesh, xo, cy, cz, rim, 0.018, 0.016, 2.4, M.rim, 30, 8);
      if (hubcap) {
        disc(mesh, xo + side * 0.012, cy, cz, rim * 0.92, side, M.chrome);
        disc(mesh, xo + side * 0.02, cy, cz, rim * 0.28, side, M.metal);
        continue;
      }
      const bx = cx + side * (ww / 2 - 0.11);
      if (o.brake !== false) {
        disc(mesh, bx, cy, cz, rim * 0.78, side, M.metal, 24);
        const a0 = 0.9;
        box(mesh, bx + side * 0.03, cy + Math.cos(a0) * rim * 0.62, cz + Math.sin(a0) * rim * 0.62, 0.05, rim * 0.34, rim * 0.26, M.caliper, a0);
      }
      for (let j = 0; j < spokes; j++) {
        const ang = (j / spokes) * TAU + 0.3, rr = rim * 0.5;
        box(mesh, xo, cy + Math.cos(ang) * rr, cz + Math.sin(ang) * rr, 0.03, rim * 0.92, rim * 0.15, M.rim, ang);
      }
      disc(mesh, xo + side * 0.014, cy, cz, rim * 0.17, side, M.chrome, 14);
    }
  }

  /* ---------------------------- Car definitions ---------------------------- */
  // body: [z, yTop, widthFactor, yBottom] rear→front. cab: [z, yTop, widthFactor].
  const SEDAN_BAND = [{ side: 'paint', top: 'glass' }, { side: 'glass', top: 'paint' }, { side: 'glass', top: 'paint' }, { side: 'paint', top: 'glass' }];
  const SHAPES = {
    sedan: {
      L: 4.6, W: 1.82, wb: 2.75, R: 0.37, rim: 0.255, ww: 0.23, belt: 0.98, lamp: 0.74,
      body: [[-2.3, .70, .78, .46], [-2.24, .90, .90, .40], [-2.0, .98, .98, .36], [-1.4, .99, 1, .34], [.3, .96, 1, .34], [1.0, .90, 1, .34], [1.8, .82, .98, .34], [2.2, .70, .92, .38], [2.3, .55, .80, .44]],
      cab: [[-1.5, .96, .84], [-1.1, 1.42, .8], [-.4, 1.56, .78], [.5, 1.54, .78], [1.05, 1.0, .84]], cabY0: .94, bands: SEDAN_BAND,
    },
    hatch: {
      L: 3.95, W: 1.74, wb: 2.45, R: 0.34, rim: 0.235, ww: 0.2, belt: 0.97, lamp: 0.72,
      body: [[-1.97, .75, .8, .5], [-1.9, .95, .92, .42], [-1.6, 1.0, .98, .36], [.3, .97, 1, .34], [1.0, .9, 1, .34], [1.6, .8, .98, .34], [1.95, .68, .9, .38], [1.98, .55, .8, .44]],
      cab: [[-1.9, 1.0, .86], [-1.75, 1.5, .82], [-.8, 1.62, .78], [.4, 1.58, .78], [1.0, 1.0, .84]], cabY0: .94, bands: SEDAN_BAND,
    },
    suv: {
      L: 4.7, W: 1.95, wb: 2.85, R: 0.42, rim: 0.29, ww: 0.27, belt: 1.15, lamp: 0.92, rails: true, e: 3.2,
      body: [[-2.35, .95, .88, .55], [-2.28, 1.2, .96, .5], [-2.0, 1.25, 1, .46], [.3, 1.2, 1, .46], [1.3, 1.12, 1, .46], [2.0, 1.02, .99, .46], [2.3, .9, .92, .5], [2.35, .78, .84, .52]],
      cab: [[-2.2, 1.2, .9], [-2.0, 1.8, .88], [0, 1.92, .86], [.7, 1.9, .86], [1.25, 1.22, .9]], cabY0: 1.15, bands: SEDAN_BAND,
    },
    coupe: {
      L: 4.5, W: 1.88, wb: 2.68, R: 0.35, rim: 0.25, ww: 0.26, belt: 0.88, lamp: 0.62, lip: true,
      body: [[-2.25, .6, .8, .38], [-2.2, .82, .94, .32], [-1.8, .92, 1, .28], [-.6, .88, 1, .27], [.8, .78, 1, .27], [1.7, .62, .98, .27], [2.2, .5, .92, .3], [2.25, .42, .82, .32]],
      cab: [[-1.55, .88, .84], [-1.0, 1.26, .8], [-.2, 1.36, .76], [.5, 1.3, .76], [1.05, .82, .84]], cabY0: .84,
      bands: [{ side: 'paint', top: 'glass' }, { side: 'glass', top: 'paint' }, { side: 'glass', top: 'paint' }, { side: 'paint', top: 'glass' }],
    },
    roadster: {
      L: 4.2, W: 1.84, wb: 2.5, R: 0.35, rim: 0.25, ww: 0.26, belt: 0.86, lamp: 0.6, lip: true,
      body: [[-2.1, .56, .8, .36], [-2.05, .8, .94, .3], [-1.6, .9, 1, .27], [-.2, .86, 1, .27], [.7, .8, 1, .27], [1.6, .64, .98, .27], [2.05, .5, .92, .3], [2.1, .42, .82, .32]],
      cab: [[-.5, .86, .8], [-.15, 1.1, .7], [.1, 1.17, .66], [.4, 1.1, .7], [.85, .84, .8]], cabY0: .82,
      bands: [{ side: 'paint', top: 'paint' }, { side: 'glass', top: 'paint' }, { side: 'glass', top: 'glass' }, { side: 'paint', top: 'glass' }],
    },
    hyper: {
      L: 4.6, W: 2.0, wb: 2.7, R: 0.36, rim: 0.255, ww: 0.32, belt: 0.8, lamp: 0.52, wing: 1.0, wide: true,
      body: [[-2.3, .58, .8, .3], [-2.2, .78, .95, .26], [-1.5, .86, 1, .22], [-.2, .8, 1, .22], [1.0, .62, 1, .22], [1.9, .48, .98, .22], [2.3, .38, .9, .24], [2.32, .32, .8, .26]],
      cab: [[-1.1, .8, .76], [-.5, 1.12, .7], [.1, 1.18, .64], [.75, 1.04, .68], [1.25, .62, .82]], cabY0: .6,
      bands: [{ side: 'paint', top: 'paint' }, { side: 'glass', top: 'paint' }, { side: 'glass', top: 'glass' }, { side: 'paint', top: 'glass' }],
    },
    muscle: {
      L: 4.9, W: 1.9, wb: 2.9, R: 0.38, rim: 0.265, ww: 0.27, belt: 1.0, lamp: 0.74, scoop: true, stripes: true,
      body: [[-2.45, .72, .8, .46], [-2.4, .98, .94, .4], [-2.0, 1.02, 1, .36], [-1.2, 1.0, 1, .34], [.4, 1.0, 1, .34], [1.3, 1.08, 1, .34], [2.1, 1.04, .99, .36], [2.4, .9, .94, .4], [2.45, .7, .85, .46]],
      cab: [[-1.4, 1.0, .84], [-.95, 1.46, .78], [-.3, 1.56, .74], [.35, 1.5, .74], [.85, 1.05, .82]], cabY0: .96, bands: SEDAN_BAND,
    },
    classic: {
      L: 4.5, W: 1.78, wb: 2.7, R: 0.37, rim: 0.26, ww: 0.2, belt: 1.0, lamp: 0.78, chrome: true, hubcap: true, e: 2.3,
      body: [[-2.25, .7, .82, .4], [-2.2, .94, .95, .36], [-1.8, 1.0, 1, .34], [.6, 1.0, 1, .34], [1.4, .96, 1, .34], [2.1, .9, .98, .36], [2.25, .74, .9, .4]],
      cab: [[-1.3, 1.0, .88], [-.95, 1.48, .84], [-.2, 1.58, .8], [.55, 1.52, .8], [.95, 1.0, .86]], cabY0: .96, bands: SEDAN_BAND,
    },
  };
  const CAR_SHAPE = { hatch: 'hatch', sedan: 'sedan', police: 'sedan', interceptor: 'coupe', gt: 'coupe', roadster: 'roadster', suv: 'suv', suvx: 'suv', classic: 'classic', muscle: 'muscle', hyper: 'hyper', hyperx: 'hyper' };
  const BIKE_SHAPE = {
    street125: { wb: 1.28, R: 0.30, wf: 0.1, wr: 0.12, fairing: 0, tail: 0.0, name: 'naked' },
    sport600: { wb: 1.38, R: 0.31, wf: 0.12, wr: 0.17, fairing: 1, tail: 0.04, name: 'sport' },
    superbike: { wb: 1.43, R: 0.32, wf: 0.125, wr: 0.2, fairing: 2, tail: 0.08, name: 'super' },
  };

  function buildCar(def, M) {
    const mesh = new Mesh(), P = SHAPES[CAR_SHAPE[def.id] || 'sedan'];
    const W2 = P.W / 2, police = def.id === 'police' || def.id === 'interceptor';

    // Lower body
    const stations = P.body.map(([z, y1, wf, y0]) => ({ z, y1, w: wf * W2, y0, e: P.e || 3.0 }));
    loft(mesh, stations, (r, s, qx, qy, qz, nx, ny) => {
      if (police && Math.abs(nx) > 0.6 && qy > 0.42 && qy < 0.92 && Math.abs(qz) < 1.3) return M.paint2;
      if (P.stripes && ny > 0.7 && Math.abs(qx) < 0.2 && qy > 0.8) return M.paint2;
      return M.paint;
    });

    // Cabin
    const bands = P.bands;
    const cab = P.cab.map(([z, y1, wf]) => ({ z, y1, w: wf * W2, y0: P.cabY0, e: P.e || 3.0 }));
    loft(mesh, cab, (r, s) => {
      const band = bands ? bands[Math.min(r, bands.length - 1)] : { side: 'glass', top: 'paint' };
      if ((s >= 4 && s <= 7)) return band.top === 'glass' ? M.glass : (police && P.stripes ? M.paint : M.paint);
      if (s <= 3 || (s >= 8 && s <= 11)) return band.side === 'glass' ? M.glass : M.paint;
      return M.paint;
    }, { capMat: M.paint });

    // Wheels
    const wy = P.R, wx = W2 - P.ww / 2 + 0.01;
    for (const z of [P.wb / 2, -P.wb / 2]) {
      for (const side of [-1, 1]) {
        wheel(mesh, M, side * wx, wy, z, { R: P.R, ww: P.ww, rim: P.rim, side, spokes: P.wide ? 6 : 5, hubcap: P.hubcap });
      }
    }

    // Lamps, grille, plates, exhaust
    const zf = P.body[P.body.length - 1][0], zr = P.body[0][0];
    for (const side of [-1, 1]) {
      box(mesh, side * W2 * 0.62, P.lamp + 0.02, zf - 0.07, 0.3, 0.08, 0.08, M.head);
      box(mesh, side * W2 * 0.64, P.lamp + 0.1, zr + 0.06, 0.4, 0.1, 0.1, M.tail);
      if (P.hubcap || P.chrome) ellipsoid(mesh, side * W2 * 0.55, P.lamp + 0.04, zf - 0.03, 0.11, 0.11, 0.07, M.chrome);
      tube(mesh, [[side * W2 * 0.45, 0.34, zr + 0.14], [side * W2 * 0.45, 0.34, zr - 0.08]], 0.04, M.chrome, 10);
      // mirrors
      const cf = P.cab[P.cab.length - 1];
      box(mesh, side * (W2 + 0.05), P.belt + 0.2, cf[0] - 0.3, 0.12, 0.09, 0.16, M.paint);
    }
    box(mesh, 0, P.lamp - 0.2, zf - 0.04, W2 * 0.7, 0.12, 0.08, M.black);
    box(mesh, 0, P.lamp - 0.34, zf - 0.02, 0.5, 0.11, 0.05, M.plate);
    box(mesh, 0, P.lamp - 0.12, zr + 0.04, 0.5, 0.11, 0.05, M.plate);
    if (P.chrome) {
      box(mesh, 0, 0.5, zf + 0.0, W2 * 1.8, 0.07, 0.08, M.chrome);
      box(mesh, 0, 0.5, zr - 0.0, W2 * 1.8, 0.07, 0.08, M.chrome);
    }
    if (P.lip) box(mesh, 0, P.body[1][1] + 0.01, zr + 0.2, P.W * 0.8, 0.04, 0.3, M.paint, -0.15);
    if (P.scoop) box(mesh, 0, 1.12, 1.25, 0.5, 0.1, 0.8, M.black, 0.08);
    if (P.rails) for (const side of [-1, 1]) tube(mesh, [[side * 0.72, 1.98, -1.8], [side * 0.72, 1.98, 0.6]], 0.025, M.metal, 8);
    if (P.wing) {
      for (const side of [-1, 1]) box(mesh, side * 0.55, 0.95, zr + 0.35, 0.06, 0.34, 0.12, M.black);
      box(mesh, 0, 1.12, zr + 0.35, P.W * 0.92, 0.05, 0.42, M.paint, -0.08);
      box(mesh, 0, 0.26, zf - 0.05, P.W * 0.98, 0.05, 0.4, M.black);
    }
    if (def.id === 'hyperx') for (const side of [-1, 1]) box(mesh, side * (W2 - 0.02), 0.52, 0.4, 0.05, 0.16, 0.8, M.black);
    if (police) {
      box(mesh, -0.28, P.cab[2][1] + 0.07, 0.15, 0.5, 0.12, 0.2, M.red);
      box(mesh, 0.28, P.cab[2][1] + 0.07, 0.15, 0.5, 0.12, 0.2, M.blue);
      box(mesh, 0, P.cab[2][1] + 0.04, 0.15, 1.1, 0.05, 0.26, M.black);
    }
    return { mesh, size: Math.hypot(P.L / 2, P.W / 2) + 0.5, pivotY: 0.7, kind: 'car', M };
  }

  function buildBike(def, M) {
    const mesh = new Mesh(), P = BIKE_SHAPE[def.id] || BIKE_SHAPE.street125;
    const { wb, R } = P, zf = wb / 2, zr = -wb / 2;
    const both = (fn) => { for (const s of [-1, 1]) fn(s); };

    wheel(mesh, M, 0, R, zf, { R, ww: P.wf, rim: R - 0.075, spokes: 6, side: 0 });
    wheel(mesh, M, 0, R, zr, { R, ww: P.wr, rim: R - 0.075, spokes: 6, side: 0 });

    // Forks, clamps, bars
    const hz = zf - 0.3;
    both((s) => {
      tube(mesh, [[s * 0.085, R, zf], [s * 0.085, 0.64, zf - 0.13]], 0.022, M.gold, 10);
      tube(mesh, [[s * 0.085, 0.64, zf - 0.13], [s * 0.095, 1.02, hz]], 0.03, M.chrome, 10);
      tube(mesh, [[s * 0.4, 1.09, hz - 0.03], [s * 0.2, 1.05, hz - 0.01], [s * 0.1, 1.04, hz]], 0.013, M.black, 8);
      tube(mesh, [[s * 0.42, 1.09, hz - 0.03], [s * 0.33, 1.08, hz - 0.03]], 0.019, M.black, 8);
      tube(mesh, [[s * 0.37, 1.1, hz - 0.05], [s * 0.4, 1.22, hz - 0.1]], 0.008, M.metal, 6);
      ellipsoid(mesh, s * 0.4, 1.24, hz - 0.1, 0.07, 0.045, 0.02, M.chrome, 10);
    });
    box(mesh, 0, 1.0, hz, 0.24, 0.04, 0.07, M.metal);

    // Front fender
    loft(mesh, [
      { z: zf - 0.26, y0: R + 0.1, y1: R + 0.14, w: 0.07, e: 3 }, { z: zf - 0.05, y0: R + 0.05, y1: R + 0.1, w: 0.08, e: 3 },
      { z: zf + 0.16, y0: R, y1: R + 0.05, w: 0.075, e: 3 }, { z: zf + 0.22, y0: R - 0.03, y1: R + 0.02, w: 0.07, e: 3 },
    ], () => M.paint, { sides: 16 });

    // Headlight
    if (!P.fairing) ellipsoid(mesh, 0, 0.96, zf + 0.0, 0.11, 0.11, 0.09, M.head, 14);

    // Engine and frame
    box(mesh, 0, 0.47, 0.05, 0.3, 0.34, 0.42, M.metal);
    box(mesh, 0, 0.7, 0.1, 0.24, 0.14, 0.26, M.black);
    for (let i = 0; i < 4; i++) box(mesh, 0, 0.62 + i * 0.0, -0.1 + i * 0.1, 0.32, 0.04, 0.03, M.black);
    box(mesh, 0, 0.5, zf - 0.55, 0.22, 0.3, 0.04, M.black);
    both((s) => {
      tube(mesh, [[s * 0.09, 0.92, hz - 0.05], [s * 0.1, 0.9, 0.25], [s * 0.1, 0.55, -0.15]], 0.02, M.metal, 8);
      tube(mesh, [[s * 0.1, 0.55, -0.15], [s * 0.09, R, zr]], 0.024, M.metal, 8);
      tube(mesh, [[s * 0.09, 0.84, -0.05], [s * 0.08, 0.88, zr + 0.2]], 0.017, M.black, 8);
      tube(mesh, [[s * 0.2, 0.34, -0.05], [s * 0.26, 0.34, -0.02]], 0.012, M.metal, 6);
    });
    tube(mesh, [[0, 0.5, -0.2], [0, 0.88, -0.02]], 0.02, M.caliper, 8);

    // Exhaust (right side)
    tube(mesh, [[0.1, 0.3, 0.38], [0.14, 0.2, 0.2], [0.17, 0.2, -0.3], [0.19, 0.3, zr + 0.1]], 0.03, M.chrome, 10);
    tube(mesh, [[0.19, 0.3, zr + 0.35], [0.2, 0.38, zr - 0.22]], 0.06, M.metal, 12);
    disc(mesh, 0.2, 0.38, zr - 0.22, 0.045, 1, M.black, 12);

    // Tank, seat and tail
    const tz = 0.1;
    loft(mesh, [
      { z: tz - 0.3, y0: 0.8, y1: 0.92, w: 0.11 }, { z: tz - 0.1, y0: 0.8, y1: 1.0, w: 0.15 },
      { z: tz + 0.2, y0: 0.83, y1: 1.02, w: 0.14 }, { z: tz + 0.4, y0: 0.9, y1: 1.0, w: 0.09 },
    ], () => M.paint, { sides: 20, e: 2.4 });
    loft(mesh, [
      { z: -0.62, y0: 0.82, y1: 0.9, w: 0.1 }, { z: -0.35, y0: 0.82, y1: 0.93, w: 0.14 }, { z: -0.08, y0: 0.82, y1: 0.95, w: 0.13 },
    ], () => M.black, { sides: 16, e: 2.8 });
    const hump = P.tail;
    loft(mesh, [
      { z: zr - 0.1, y0: 0.88 + hump, y1: 0.98 + hump, w: 0.06 }, { z: -0.5, y0: 0.84 + hump / 2, y1: 0.98 + hump, w: 0.1 },
      { z: -0.2, y0: 0.8, y1: 0.93, w: 0.12 },
    ], () => M.paint, { sides: 16, e: 2.6 });
    box(mesh, 0, 0.9 + hump, zr - 0.1, 0.16, 0.05, 0.03, M.tail);
    box(mesh, 0, 0.8 + hump / 2, zr + 0.0, 0.12, 0.1, 0.04, M.plate, 0.5);

    // Fairing
    if (P.fairing) {
      const big = P.fairing === 2;
      loft(mesh, [
        { z: zf - 0.5, y0: 0.6, y1: 1.1, w: 0.13 }, { z: zf - 0.32, y0: 0.58, y1: 1.12, w: big ? 0.19 : 0.17 },
        { z: zf - 0.14, y0: 0.62, y1: 1.0, w: 0.15 }, { z: zf + 0.04, y0: 0.7, y1: 0.93, w: 0.09 }, { z: zf + 0.13, y0: 0.76, y1: 0.89, w: 0.035 },
      ], () => M.paint, { sides: 20, e: 2.3 });
      box(mesh, 0, 1.17, zf - 0.3, 0.22, 0.2, 0.012, M.glass, -0.95);
      for (const s of [-1, 1]) box(mesh, s * 0.055, 0.86, zf + 0.06, 0.08, 0.04, 0.03, M.head);
      loft(mesh, [
        { z: -0.2, y0: 0.26, y1: 0.55, w: 0.16 }, { z: 0.2, y0: 0.24, y1: 0.56, w: 0.17 }, { z: zf - 0.2, y0: 0.3, y1: 0.58, w: 0.12 },
      ], () => (big ? M.paint2 : M.paint), { sides: 16, e: 2.6 });
    } else {
      box(mesh, 0, 1.12, hz - 0.03, 0.12, 0.07, 0.07, M.black);
    }
    return { mesh, size: 1.9, pivotY: 0.62, kind: 'bike', M };
  }

  const cache = new Map();
  /** Build (or reuse) the 3D model of a catalogue vehicle. */
  function model(def, color) {
    const key = `${def.id}|${color || ''}`;
    if (cache.has(key)) return cache.get(key);
    const M = makeMaterials(color || def.color, def.id === 'police' ? '#f2f5f8' : def.id === 'interceptor' ? '#e6ebf2' : def.id === 'muscle' ? '#f3f3f3' : null);
    const m = def.kind === 'bike' ? buildBike(def, M) : buildCar(def, M);
    m.def = def;
    cache.set(key, m);
    return m;
  }

  /* ------------------------------ Rasteriser ------------------------------- */

  const norm3 = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
  const L1 = norm3(-0.45, 0.8, -0.4), L2 = norm3(0.8, 0.25, -0.35), L3 = norm3(0.1, 0.4, 0.9);
  const envOut = [0, 0, 0];

  /** Studio environment: sky gradient, dark floor, soft boxes. Used for reflections. */
  function env(rx, ry, rz) {
    let r, g, b;
    if (ry > 0) { const t = Math.pow(ry, 0.55); r = mix(0.46, 0.1, t); g = mix(0.5, 0.13, t); b = mix(0.58, 0.22, t); }
    else { const t = Math.min(1, -ry * 1.8); r = mix(0.34, 0.04, t); g = mix(0.33, 0.04, t); b = mix(0.34, 0.05, t); }
    const top = smooth(0.6, 0.7, ry) * (1 - smooth(0.9, 0.97, ry)) * (1 - smooth(0.4, 0.65, Math.abs(rx)));
    const left = (1 - smooth(0.05, 0.16, Math.abs(rx + 0.8))) * smooth(0.0, 0.12, ry) * (1 - smooth(0.45, 0.7, ry));
    const right = (1 - smooth(0.04, 0.1, Math.abs(rx - 0.85))) * smooth(0.1, 0.2, ry) * (1 - smooth(0.3, 0.4, ry));
    const lit = top * 1.7 + left * 1.1 + right * 0.6;
    envOut[0] = r + lit; envOut[1] = g + lit; envOut[2] = b + lit * 1.05;
  }

  const px = [0, 0, 0];

  /** Shade one pixel. Normal and view vector are unit length, view space. */
  function shade(nx, ny, nz, vx, vy, vz, m) {
    let ndv = nx * vx + ny * vy + nz * vz;
    if (ndv < 0) { nx = -nx; ny = -ny; nz = -nz; ndv = -ndv; }
    const d1 = Math.max(0, nx * L1[0] + ny * L1[1] + nz * L1[2]);
    const d2 = Math.max(0, nx * L2[0] + ny * L2[1] + nz * L2[2]);
    const d3 = Math.max(0, nx * L3[0] + ny * L3[1] + nz * L3[2]);
    const amb = 0.1 + 0.24 * (ny * 0.5 + 0.5);
    const diff = amb + d1 * 0.95 + d2 * 0.3 + d3 * 0.32;
    let hx = L1[0] + vx, hy = L1[1] + vy, hz = L1[2] + vz;
    const hl = Math.hypot(hx, hy, hz) || 1;
    const spec = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hl), m.shin) * m.spec;
    const rr = 2 * ndv;
    env(rr * nx - vx, rr * ny - vy, rr * nz - vz);
    const fr = Math.min(1, m.refl + (1 - m.refl) * Math.pow(1 - ndv, 5) * m.fres);
    const k = diff * (1 - fr * 0.7);
    const em = m.emis * 1.5;
    px[0] = m.c[0] * (k + em) + envOut[0] * fr + spec * 1.3;
    px[1] = m.c[1] * (k + em) + envOut[1] * fr + spec * 1.3;
    px[2] = m.c[2] * (k + em) + envOut[2] * fr + spec * 1.3;
  }

  /**
   * Render a model into an RGBA buffer (transparent background).
   * o: {yaw, pitch, w, h, dist, focal, ox, oy}
   */
  function rasterise(mod, o) {
    const { w, h } = o, yaw = o.yaw, pitch = o.pitch;
    const mesh = mod.mesh, P = mesh.p, N = mesh.n, I = mesh.i, Mt = mesh.m, nv = mesh.count;
    const f = o.focal || h * 1.9, dist = o.dist, ox = o.ox || 0, oy = o.oy || 0, py0 = mod.pivotY;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const X = new Float32Array(nv), Y = new Float32Array(nv), IZ = new Float32Array(nv);
    const NX = new Float32Array(nv), NY = new Float32Array(nv), NZ = new Float32Array(nv);
    for (let i = 0; i < nv; i++) {
      const x = P[i * 3], y = P[i * 3 + 1] - py0, z = P[i * 3 + 2];
      const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
      const y2 = y * cp + z1 * sp, z2 = -y * sp + z1 * cp + dist;
      const iz = 1 / z2;
      IZ[i] = iz; X[i] = w * 0.5 + ox + f * x1 * iz; Y[i] = h * 0.5 + oy - f * y2 * iz;
      const a = N[i * 3], b = N[i * 3 + 1], c = N[i * 3 + 2];
      const a1 = a * cy + c * sy, c1 = -a * sy + c * cy;
      NX[i] = a1; NY[i] = b * cp + c1 * sp; NZ[i] = -b * sp + c1 * cp;
    }
    const buf = new Uint8ClampedArray(w * h * 4), zb = new Float32Array(w * h);
    const cx0 = w * 0.5 + ox, cy0 = h * 0.5 + oy, inf = 1 / f;
    for (let t = 0; t < Mt.length; t++) {
      const ia = I[t * 3], ib = I[t * 3 + 1], ic = I[t * 3 + 2];
      const x0 = X[ia], y0 = Y[ia], x1 = X[ib], y1 = Y[ib], x2 = X[ic], y2 = Y[ic];
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (area > -1e-4 && area < 1e-4) continue;
      const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxX = Math.min(w - 1, Math.ceil(Math.max(x0, x1, x2)));
      const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxY = Math.min(h - 1, Math.ceil(Math.max(y0, y1, y2)));
      if (minX > maxX || minY > maxY) continue;
      const inv = 1 / area, mat = Mt[t];
      const iz0 = IZ[ia], iz1 = IZ[ib], iz2 = IZ[ic];
      for (let y = minY; y <= maxY; y++) {
        const py = y + 0.5;
        for (let x = minX; x <= maxX; x++) {
          const pxx = x + 0.5;
          const e0 = ((x1 - pxx) * (y2 - py) - (x2 - pxx) * (y1 - py)) * inv;
          const e1 = ((x2 - pxx) * (y0 - py) - (x0 - pxx) * (y2 - py)) * inv;
          const e2 = 1 - e0 - e1;
          if (e0 < -1e-5 || e1 < -1e-5 || e2 < -1e-5) continue;
          const izp = e0 * iz0 + e1 * iz1 + e2 * iz2;
          const idx = y * w + x;
          if (izp <= zb[idx]) continue;
          zb[idx] = izp;
          let nx = e0 * NX[ia] + e1 * NX[ib] + e2 * NX[ic];
          let ny = e0 * NY[ia] + e1 * NY[ib] + e2 * NY[ic];
          let nz = e0 * NZ[ia] + e1 * NZ[ib] + e2 * NZ[ic];
          const nl = 1 / (Math.hypot(nx, ny, nz) || 1);
          nx *= nl; ny *= nl; nz *= nl;
          const zz = 1 / izp;
          const ex = (pxx - cx0) * inf * zz, ey = -(py - cy0) * inf * zz;
          const vl = 1 / Math.hypot(ex, ey, zz);
          shade(nx, ny, nz, -ex * vl, -ey * vl, -zz * vl, mat);
          const o4 = idx * 4;
          for (let c = 0; c < 3; c++) {
            const v = px[c];
            buf[o4 + c] = (v / (1 + v * 0.3)) * 255 * 1.1;       // soft shoulder, keeps highlights from clipping hard
          }
          buf[o4 + 3] = 255;
        }
      }
    }
    return buf;
  }

  /** Screen position of a model-space point for the same camera as rasterise(). */
  function project(mod, o, x, y, z) {
    const f = o.focal || o.h * 1.9, cy = Math.cos(o.yaw), sy = Math.sin(o.yaw), cp = Math.cos(o.pitch), sp = Math.sin(o.pitch);
    y -= mod.pivotY;
    const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
    const y2 = y * cp + z1 * sp, z2 = -y * sp + z1 * cp + o.dist;
    return [o.w * 0.5 + (o.ox || 0) + (f * x1) / z2, o.h * 0.5 + (o.oy || 0) - (f * y2) / z2, f / z2];
  }

  function toCanvas(buf, w, h, canvas) {
    const c = canvas || document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').putImageData(new ImageData(buf, w, h), 0, 0);
    return c;
  }

  /* ----------------------------- Game sprites ------------------------------ */
  // The player's car seen from behind, pre-rendered for a few steering angles.
  const SPRITE = { w: 400, h: 300, dist: 9.5, focal: 950, pitch: 0.2 };
  const sprites = new Map();

  function spriteFrame(def, yawDeg, brake) {
    const key = `${def.id}|${yawDeg}|${brake ? 1 : 0}`;
    if (sprites.has(key)) return sprites.get(key);
    const mod = model(def);
    mod.M.tail.emis = brake ? 2.0 : 0.55;
    const o = { yaw: (yawDeg * Math.PI) / 180, pitch: SPRITE.pitch, w: SPRITE.w, h: SPRITE.h, dist: SPRITE.dist, focal: SPRITE.focal, oy: 70 };
    const canvas = toCanvas(rasterise(mod, o), SPRITE.w, SPRITE.h);
    const [ax, ay] = project(mod, o, 0, 0, 0);
    const frame = { canvas, ax, ay, ppm: SPRITE.focal / SPRITE.dist };
    sprites.set(key, frame);
    return frame;
  }

  /** Nearest pre-rendered frame for a steering angle in degrees. */
  function sprite(def, yawDeg, brake) {
    const bin = Math.max(-12, Math.min(12, Math.round(yawDeg / 4) * 4));
    return spriteFrame(def, bin, brake);
  }

  function warm(def) { for (const b of [0, 1]) for (const y of [-12, -8, -4, 0, 4, 8, 12]) spriteFrame(def, y, !!b); }

  return { model, rasterise, project, toCanvas, sprite, warm, SHAPES, hex };
})();

/* ============================ Garage turntable ============================ */

class ShowroomView {
  constructor() {
    this.el = createElement('div', undefined, 'showroom');
    this.canvas = createElement('canvas');
    this.stage = document.createElement('canvas');
    this.caption = createElement('div', undefined, 'show-caption');
    this.hint = createElement('small', 'Drag to turn · arrows · views', 'show-hint');
    const bar = createElement('div', undefined, 'show-bar');
    const make = (label, title, fn, cls) => {
      const b = createElement('button', label, cls || 'chip');
      b.type = 'button'; b.title = title; b.setAttribute('aria-label', title);
      b.onclick = fn;
      return b;
    };
    this.autoBtn = make('⟳ Auto', 'Turntable on or off', () => { this.auto = !this.auto; this.sync(); }, 'chip on');
    bar.append(
      make('◀', 'Turn left', () => this.nudge(-0.5), 'chip arrow'),
      make('Rear', 'Rear view', () => this.face(0)), make('Side', 'Side view', () => this.face(Math.PI / 2)),
      make('Front', 'Front view', () => this.face(Math.PI)), make('3/4', 'Three-quarter view', () => this.face(2.35)),
      make('Top', 'View from above', () => this.pitchTo(1.15), 'chip'),
      this.autoBtn,
      make('▶', 'Turn right', () => this.nudge(0.5), 'chip arrow'),
    );
    this.el.append(this.canvas, this.caption, this.hint, bar);

    this.yaw = 2.35; this.target = null; this.vel = 0; this.pitch = 0.2; this.pitchGoal = 0.2;
    this.auto = true; this.idleAt = 0; this.dirty = true; this.running = false; this.def = null;
    this.ss = 1.4; this.cost = 0; this.last = 0;

    let dragging = false, lastX = 0, lastY = 0;
    this.canvas.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; this.canvas.setPointerCapture(e.pointerId); this.target = null; this.vel = 0; this.pause(); });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.vel = (e.clientX - lastX) * 0.011; this.yaw -= this.vel; lastX = e.clientX;
      this.pitchGoal = Math.min(1.2, Math.max(0.02, this.pitchGoal + (e.clientY - lastY) * 0.006)); lastY = e.clientY;
      this.dirty = true;
    });
    const end = () => { dragging = false; };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    this.canvas.style.touchAction = 'pan-y';
  }

  pause() { this.auto = false; this.idleAt = performance.now(); this.sync(); }
  sync() { this.autoBtn.className = `chip${this.auto ? ' on' : ''}`; }
  nudge(a) { this.target = this.yaw + a; this.auto = false; this.sync(); }
  face(a) {
    const d = ((a - this.yaw) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    this.target = this.yaw + d; this.pitchGoal = 0.2; this.auto = false; this.sync();
  }
  pitchTo(p) { this.pitchGoal = p; this.auto = false; this.sync(); this.dirty = true; }

  /** Show a catalogue vehicle; caption says what the player has done with it. */
  show(def, status) {
    if (this.def !== def) { this.def = def; this.model = Showroom.model(def); this.dirty = true; }
    this.caption.replaceChildren(createElement('strong', def.name), createElement('span', `${def.cat} · ${def.weight} kg · ${status}`));
    this.start();
  }

  start() { if (!this.running) { this.running = true; this.last = performance.now(); requestAnimationFrame((t) => this.frame(t)); } }

  frame(now) {
    if (!this.el.isConnected || this.canvas.offsetParent === null || document.hidden) { this.running = false; return; }
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.target !== null) {
      const d = this.target - this.yaw;
      this.yaw += d * Math.min(1, dt * 9);
      if (Math.abs(d) < 0.002) { this.yaw = this.target; this.target = null; }
      this.dirty = true;
    } else if (Math.abs(this.vel) > 0.0004) { this.yaw -= this.vel; this.vel *= 0.92; this.dirty = true; }
    if (this.auto) { this.yaw += dt * 0.55; this.dirty = true; }
    else if (this.idleAt && now - this.idleAt > 6000 && this.target === null) { this.auto = true; this.idleAt = 0; this.sync(); }
    if (Math.abs(this.pitchGoal - this.pitch) > 0.002) { this.pitch += (this.pitchGoal - this.pitch) * Math.min(1, dt * 8); this.dirty = true; }
    if (this.dirty) this.draw();
    requestAnimationFrame((t) => this.frame(t));
  }

  draw() {
    const t0 = performance.now();
    const cw = Math.max(260, this.canvas.clientWidth), ch = Math.max(160, this.canvas.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) { this.canvas.width = bw; this.canvas.height = bh; }
    const rw = Math.round(cw * this.ss), rh = Math.round(ch * this.ss);
    const mod = this.model, ctx = this.canvas.getContext('2d');
    const dist = mod.size * 2.45, cam = { yaw: this.yaw, pitch: this.pitch, w: rw, h: rh, dist, focal: rh * 1.7, oy: rh * 0.04 };
    mod.M.tail.emis = 0.6;
    const buf = Showroom.rasterise(mod, cam);
    Showroom.toCanvas(buf, rw, rh, this.stage);

    // Backdrop: soft spot on a dark studio floor
    const g = ctx.createLinearGradient(0, 0, 0, bh);
    g.addColorStop(0, '#1d2536'); g.addColorStop(0.5, '#0f141e'); g.addColorStop(0.62, '#151b28'); g.addColorStop(1, '#080b11');
    ctx.fillStyle = g; ctx.fillRect(0, 0, bw, bh);
    const [gx, gy, gs] = Showroom.project(mod, cam, 0, 0, 0), k = bw / rw;
    const spot = ctx.createRadialGradient(gx * k, gy * k, 0, gx * k, gy * k, bw * 0.55);
    spot.addColorStop(0, 'rgba(120,160,255,0.28)'); spot.addColorStop(1, 'rgba(120,160,255,0)');
    ctx.save(); ctx.translate(0, 0); ctx.scale(1, 0.38); ctx.translate(0, gy * k * (1 / 0.38 - 1));
    ctx.fillStyle = spot; ctx.fillRect(0, 0, bw, bh / 0.38); ctx.restore();

    // Shadow and mirror reflection on the floor
    const sr = mod.size * gs * k;
    ctx.save();
    ctx.translate(gx * k, gy * k); ctx.scale(1, 0.3 + this.pitch * 0.22);
    const sh = ctx.createRadialGradient(0, 0, 0, 0, 0, sr * 1.05);
    sh.addColorStop(0, 'rgba(0,0,0,0.75)'); sh.addColorStop(0.7, 'rgba(0,0,0,0.4)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(0, 0, sr * 1.05, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(0, gy * k * 2); ctx.scale(1, -1);
    ctx.globalAlpha = 0.2;
    ctx.drawImage(this.stage, 0, 0, bw, bh);
    ctx.restore();
    const fade = ctx.createLinearGradient(0, gy * k, 0, gy * k + bh * 0.3);
    fade.addColorStop(0, 'rgba(8,11,17,0)'); fade.addColorStop(1, 'rgba(8,11,17,0.96)');
    ctx.fillStyle = fade; ctx.fillRect(0, gy * k, bw, bh);

    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.stage, 0, 0, bw, bh);
    this.dirty = false;

    // Keep the turntable smooth on slow machines
    const took = performance.now() - t0;
    this.cost = this.cost * 0.8 + took * 0.2;
    if (this.cost > 34 && this.ss > 0.8) this.ss = Math.max(0.8, this.ss - 0.1);
    else if (this.cost < 14 && this.ss < 1.5) this.ss = Math.min(1.5, this.ss + 0.05);
  }
}
