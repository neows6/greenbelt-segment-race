// Reads GPX, TCX and FIT ride files, and times a ride against a course line. No page code here.
const R = 6371000, rad = Math.PI / 180;
function dist(a, b) {
  const x = (b[1] - a[1]) * rad * Math.cos((a[0] + b[0]) / 2 * rad), y = (b[0] - a[0]) * rad;
  return Math.hypot(x, y) * R;
}
// Closest approach of point p to the leg a-b: [metres, fraction along the leg]
function toLeg(p, a, b) {
  const k = Math.cos(p[0] * rad), bx = (b[1] - a[1]) * k, by = b[0] - a[0], px = (p[1] - a[1]) * k, py = p[0] - a[0];
  const L = bx * bx + by * by, f = L ? Math.max(0, Math.min(1, (px * bx + py * by) / L)) : 0;
  return [Math.hypot(px - f * bx, py - f * by) * rad * R, f];
}

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'text/xml'), out = [];
  const val = (n, t) => n.getElementsByTagNameNS('*', t)[0]?.textContent;
  for (const n of doc.getElementsByTagNameNS('*', 'trkpt'))
    out.push([+n.getAttribute('lat'), +n.getAttribute('lon'), Date.parse(val(n, 'time')) / 1000, parseFloat(val(n, 'ele'))]);
  for (const n of doc.getElementsByTagNameNS('*', 'Trackpoint'))
    out.push([parseFloat(val(n, 'LatitudeDegrees')), parseFloat(val(n, 'LongitudeDegrees')), Date.parse(val(n, 'Time')) / 1000, parseFloat(val(n, 'AltitudeMeters'))]);
  return out;
}

function parseFit(buf) {
  const v = new DataView(buf), defs = {}, out = [];
  let p = v.getUint8(0), last = 0;
  const end = Math.min(buf.byteLength, p + v.getUint32(4, true));
  while (p < end) {
    const h = v.getUint8(p++), packed = h & 0x80, id = packed ? (h >> 5) & 3 : h & 15;
    if (!packed && h & 0x40) {
      const le = !v.getUint8(p + 1), num = v.getUint16(p + 2, le), n = v.getUint8(p + 4), f = [];
      p += 5;
      for (let i = 0; i < n; i++, p += 3) f.push([v.getUint8(p), v.getUint8(p + 1)]);
      let extra = 0;
      if (h & 0x20) { const m = v.getUint8(p++); for (let i = 0; i < m; i++, p += 3) extra += v.getUint8(p + 1); }
      defs[id] = { le, num, f, extra };
      continue;
    }
    const d = defs[id];
    if (!d) throw Error('damaged');
    let t = null, la = null, lo = null, el = NaN;
    if (packed) { const o = h & 31; t = last + ((o - (last & 31)) & 31); }
    for (const [n, s] of d.f) {
      if (n === 253 && s === 4) t = v.getUint32(p, d.le);
      if (d.num === 20) {
        if (n === 0 && s === 4) la = v.getInt32(p, d.le);
        if (n === 1 && s === 4) lo = v.getInt32(p, d.le);
        if (n === 2 && s === 2) { const a = v.getUint16(p, d.le); if (a !== 65535) el = a / 5 - 500; }
        if (n === 78 && s === 4) { const a = v.getUint32(p, d.le); if (a !== 4294967295) el = a / 5 - 500; }
      }
      p += s;
    }
    p += d.extra;
    if (t != null) last = t;
    if (d.num === 20 && la != null && lo != null && la !== 0x7fffffff && lo !== 0x7fffffff)
      out.push([la * 180 / 2 ** 31, lo * 180 / 2 ** 31, t + 631065600, el]);
  }
  return out;
}

// First ride file inside a zip, which is how Garmin Connect exports an original file
async function unzip(buf) {
  const v = new DataView(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw Error('zip');
  for (let n = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true); n--;) {
    const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    if (/\.(fit|gpx|tcx)$/i.test(new TextDecoder().decode(new Uint8Array(buf, p + 46, nl)))) {
      const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), part = buf.slice(from, from + size);
      return how ? new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer() : part;
    }
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  throw Error('zip');
}

// Returns [[lat, lng, seconds, elevation], ...] in time order
async function readRide(file) {
  if (file.size > 30e6) throw Error('That file is over 30 MB, which is too large for one ride.');
  let buf = await file.arrayBuffer(), b = new Uint8Array(buf);
  if (b[0] === 0x1f && b[1] === 0x8b) {
    buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    b = new Uint8Array(buf);
  }
  if (b[0] === 0x50 && b[1] === 0x4b) {
    try { buf = await unzip(buf); } catch { throw Error('No GPX, TCX or FIT file found inside that zip.'); }
    b = new Uint8Array(buf);
  }
  let pts;
  try {
    pts = String.fromCharCode(...b.slice(8, 12)) === '.FIT' ? parseFit(buf) : parseXml(new TextDecoder().decode(buf).trim());
  } catch { throw Error('That file could not be read. Export the ride again and retry.'); }
  pts = pts.filter(q => isFinite(q[0]) && isFinite(q[1]) && isFinite(q[2])).sort((a, b) => a[2] - b[2]);
  pts = pts.filter((q, i) => !i || q[2] > pts[i - 1][2]);
  if (pts.length < 20) throw Error('No timed GPS track found in that file. Use a GPX, TCX or FIT file of an outdoor ride.');
  return pts;
}

// Points every `step` metres along a line
function resample(line, step) {
  const out = [line[0]];
  let left = step;
  for (let i = 1; i < line.length; i++) {
    let a = line[i - 1], d = dist(a, line[i]);
    while (d >= left) {
      const f = left / d;
      a = a.map((x, k) => x + (line[i][k] - x) * f);
      out.push(a); d -= left; left = step;
    }
    left -= d;
  }
  if (dist(out.at(-1), line.at(-1)) > step / 4) out.push(line.at(-1));
  return out;
}

const lineLength = l => l.reduce((s, p, i) => i ? s + dist(l[i - 1], p) : 0, 0);

function climb(line) {
  const e = line.map(p => p[2]).filter(isFinite);
  if (e.length < line.length * .8) return null;
  let up = 0, down = 0, ref = e[0];
  for (const x of e) if (Math.abs(x - ref) >= 1) { x > ref ? up += x - ref : down += ref - x; ref = x; }
  return { up, down };
}

// Course line from part of a ride, start and end in seconds
function cutCourse(ride, from, to) {
  const part = ride.filter(p => p[2] >= from && p[2] <= to).map(p => [p[0], p[1], p[3]]);
  if (part.length < 5) throw Error('That part of the ride has too few GPS points.');
  const line = resample(part, 10), c = climb(line);
  if (lineLength(line) < 100) throw Error('A course needs to be at least 100 metres long.');
  return { line: line.map(p => [+p[0].toFixed(6), +p[1].toFixed(6), isFinite(p[2]) ? +p[2].toFixed(1) : null]), metres: Math.round(lineLength(line)), up: c && Math.round(c.up), down: c && Math.round(c.down) };
}

const GATE = 25, LANE = 35;
// Crossings of the gate drawn square across the course at `p`, facing `to`: [{i, t}]
function crossings(ride, p, to) {
  const k = Math.cos(p[0] * rad), ux = (to[1] - p[1]) * k, uy = to[0] - p[0], L = Math.hypot(ux, uy), m = rad * R;
  const at = q => { const x = (q[1] - p[1]) * k * m, y = (q[0] - p[0]) * m; return [(x * ux + y * uy) / L, (x * uy - y * ux) / L]; };
  const out = [];
  let a = at(ride[0]), near = null;
  const flush = () => { if (near && !near.hit) out.push({ i: near.i, t: near.t }); near = null; };
  for (let i = 1; i < ride.length; i++) {
    const b = at(ride[i]), [d, g] = toLeg(p, ride[i - 1], ride[i]), dt = ride[i][2] - ride[i - 1][2];
    if (d <= GATE) {
      if (!near) near = { d: Infinity, hit: false };
      if (d < near.d) Object.assign(near, { d, i, t: ride[i - 1][2] + g * dt });
      // Riders often stop right on a line, a step short of crossing it: within 5 m counts too
      if (d <= 5) { out.push({ i, t: ride[i - 1][2] + g * dt }); near.hit = true; }
      if (a[0] < 0 && b[0] >= 0) {
        const f = a[0] / (a[0] - b[0]);
        if (Math.abs(a[1] + f * (b[1] - a[1])) <= GATE) { out.push({ i, t: ride[i - 1][2] + f * dt }); near.hit = true; }
      }
    } else flush();
    a = b;
  }
  flush();
  return out.sort((x, y) => x.t - y.t);
}
// Every full pass of the course: [{start, seconds}], elapsed time, stops included.
// The clock runs from the last start crossing to the first finish crossing.
function findPasses(ride, line) {
  const marks = resample(line, 40), len = lineLength(line), n = marks.length, out = [];
  const starts = crossings(ride, line[0], line[Math.min(2, line.length - 1)]);
  const last = line.at(-1), prev = line.at(-3) || line[0];
  const ends = crossings(ride, last, [2 * last[0] - prev[0], 2 * last[1] - prev[1]]);
  for (const s of starts) {
    let k = 1, gone = 0, end = null;
    for (let i = s.i; i < ride.length && !end; i++) {
      gone += dist(ride[i - 1], ride[i]);
      if (gone > len * 1.35 + 80) break;
      while (k < n - 1 && toLeg(marks[k], ride[i - 1], ride[i])[0] <= LANE) k++;
      if (k >= n - 1 && gone > len * .75) end = ends.find(e => e.i === i && e.t > s.t);
    }
    if (!end) continue;
    const pass = { start: s.t, seconds: Math.round(end.t - s.t), end: end.t };
    if (out.length && out.at(-1).end === end.t) out.pop();
    out.push(pass);
  }
  return out;
}
if (typeof module !== 'undefined') module.exports = { toLeg, dist, parseFit, resample, cutCourse, findPasses, lineLength, readRide };
