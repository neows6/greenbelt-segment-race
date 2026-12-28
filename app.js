{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const AGES = ['18–29', '30–39', '40–49', '50–59', '60+'];
const PAINT = ['#ffd43a', '#f5f2e4', '#5fb4ff', '#ff7a66', '#ff9f43', '#c79bff'];
const clock = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const nyDay = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t * 1000));
const today = () => nyDay(Date.now() / 1000);
const nice = d => new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const miles = m => (m / 1609.344).toFixed(2) + ' mi', feet = m => Math.round(m * 3.28084) + ' ft';
const say = (id, text, bad) => { $(id).textContent = text; $(id).classList.toggle('bad', !!bad); };

const LOCAL = !!window.STATIC_PREVIEW; // the no-login preview keeps everything in this browser
let db = null, me = null, lead = false, marks = null, sample = LOCAL, chosen = null, cutRide = null, busy = false;
const data = { events: {}, segments: {}, riders: {}, results: {}, library: {} };
const mapLink = id => /^\d+$/.test(id ?? '') ? `<a href="https://www.strava.com/segments/${id}" target="_blank" rel="noopener">Strava map</a>` : '';

for (const id of ['fage', 'rage']) $(id).insertAdjacentHTML('beforeend', AGES.map(a => `<option>${a}</option>`).join(''));

const segs = () => Object.entries(data.segments).sort((a, b) => (a[1].order ?? 99) - (b[1].order ?? 99) || (a[0] < b[0] ? -1 : 1));
const color = id => PAINT[Math.max(0, segs().findIndex(s => s[0] === id)) % PAINT.length];
const events = () => Object.entries(data.events).sort((a, b) => a[1].start < b[1].start ? -1 : 1);
const eventId = () => data.events[chosen] ? chosen : (events().find(e => !e[1].closed && e[1].end >= today()) || events().at(-1) || [])[0];
const inRace = e => segs().filter(([id]) => e?.courses?.includes(id));

function fill(sel, options, value) {
  const el = $(sel), html = options.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
  if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  if (value != null && options.some(o => o[0] === value)) el.value = value;
}

// Made-up riders for the preview, never saved
function sampleRows(eid) {
  const riders = {}, results = {};
  for (let i = 0; i < 9; i++) {
    riders['s' + i] = { name: 'Sample rider ' + (i + 1), cat: ['Men', 'Women', 'Open'][i % 7 === 6 ? 2 : i % 2], age: AGES[(i * 3) % 5] };
    const r = {};
    inRace(data.events[eid]).forEach(([id, s], j) => { if (i < 7 || j < 2) r[id] = { sec: Math.round((s.metres || 1300) / (5.4 - i * .17 + ((i * 7 + j * 5) % 4) * .09)), v: s.v || 0 }; });
    results['s' + i] = { events: { [eid]: r } };
  }
  return { riders, results };
}

// Real riders, plus the made-up ones while the preview is on
function source(eid) {
  if (!sample) return data;
  const s = sampleRows(eid);
  return LOCAL ? { riders: { ...s.riders, ...data.riders }, results: { ...s.results, ...data.results } } : s;
}

function ranking(eid, course, cat, age, source = data) {
  const e = data.events[eid], list = inRace(e), out = [];
  for (const [uid, r] of Object.entries(source.riders)) {
    if (cat && r.cat !== cat || age && r.age !== age) continue;
    const mine = source.results[uid]?.events?.[eid] || {};
    const got = list.filter(([id, s]) => Number.isFinite(mine[id]?.sec) && (mine[id].v || 0) === (s.v || 0) && (!course || id === course));
    if (got.length) out.push({ uid, r, n: got.length, sec: got.reduce((t, [id]) => t + mine[id].sec, 0) });
  }
  out.sort((a, b) => b.n - a.n || a.sec - b.sec);
  out.forEach((x, i) => { const p = out[i - 1]; x.place = p && p.n === x.n && p.sec === x.sec ? p.place : i + 1; });
  return out;
}

function profile(line, paint) {
  const e = line.map(p => p[2]).filter(x => x != null);
  if (e.length < 5) return '';
  const lo = Math.min(...e), hi = Math.max(lo + 12, ...e), pts = e.map((y, i) => `${(i / (e.length - 1) * 300).toFixed(1)},${(78 - (y - lo) / (hi - lo) * 66).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 300 86" preserveAspectRatio="none" role="img" aria-label="Elevation profile"><polygon points="0,86 ${pts} 300,86" fill="${paint}" opacity=".28"/><polyline points="${pts}" fill="none" stroke="${paint}" stroke-width="3" vector-effect="non-scaling-stroke"/></svg>`;
}

function draw() {
  const eid = eventId(), e = data.events[eid], list = inRace(e);
  if (e) {
    $('ename').textContent = e.name;
    const t = today(), left = Math.round((Date.parse(e.end) - Date.parse(t)) / 864e5);
    $('edates').textContent = `${nice(e.start)} to ${nice(e.end)}. ` + (e.closed ? 'Final results are in.' : t < e.start ? 'Not started yet.' : t > e.end ? 'Riding is over. Results stay provisional until the leads close the race.' : left ? `${left} day${left > 1 ? 's' : ''} left to ride.` : 'Last day to ride.');
    if (LOCAL) $('edates').textContent = e.closed ? 'Preview. This is how final results and awards will look.' : 'Preview. Try anything you like: what you add stays in this browser, and no one else sees it.';
  } else if (db) $('edates').textContent = lead ? 'No race yet. Set one up in the leads desk below.' : 'No race is scheduled yet.';
  fill('fevent', events().map(([id, x]) => [id, x.name]), eid);
  const c = $('fcourse').value;
  fill('fcourse', [['', 'Overall'], ...list.map(([id, s]) => [id, s.name])], c);
  const course = $('fcourse').value;
  $('wood').innerHTML = `<svg viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true"><g fill="#1d4030">${[30, 95, 210, 330, 415, 560, 640, 770, 850, 955].map((x, i) => `<path d="M${x} 0h${14 + i % 3 * 7}l5 300h-${24 + i % 3 * 7}z"/>`).join('')}</g><path d="M0 262q250-34 500-8t500-12v58H0z" fill="#183527"/></svg>` +
    list.map(([id, s]) => `<button class="trunk" data-c="${esc(id)}" aria-pressed="${id === course}"><span class="blaze" style="background:${color(id)}">${esc(s.short || s.name)}<span>${s.metres ? miles(s.metres) : 'Line not set'}</span></span></button>`).join('');
  $('btitle').textContent = course ? data.segments[course].name + ' results' : 'Overall results';

  const src = eid ? source(eid) : data, rows = eid ? ranking(eid, course, $('fcat').value, $('fage').value, src) : [];
  $('table').innerHTML = (sample ? LOCAL ? '<p class="soft" style="margin-top:16px">The sample riders are made up. Times you add show up beside them, in this browser only.</p>' : '<p class="soft" style="margin-top:16px">These are made-up sample riders. <button class="btn alt" data-sample>Hide them</button></p>' : '') + (rows.length
    ? `<table><thead><tr><th>Place</th><th>Rider</th><th>${course ? 'Time' : 'Total'}</th></tr></thead><tbody>${rows.map(x => `<tr><td><span class="pl p${x.place}">${x.place}</span></td><td>${esc(x.r.name)}<small>${esc(x.r.cat)}, ${esc(x.r.age)}${course ? '' : `, ${x.n} of ${list.length} courses`}</small></td><td>${clock(x.sec)}</td></tr>`).join('')}</tbody></table>`
    : db && !sample ? `<div class="empty"><h3>No times here yet</h3><p>${list.some(([, s]) => s.line) ? 'Register, ride and upload the first one.' : 'The leads still need to set the course lines before rides can be timed.'}</p>${eid ? '<button class="btn alt" data-sample>Preview with sample riders</button>' : ''}</div>` : '');

  $('awards').hidden = !e?.closed;
  if (e?.closed) $('awardlist').innerHTML = [['Overall', ''], ['Women', 'Women'], ['Men', 'Men'], ['Open', 'Open']].map(([t, k]) => {
    const w = ranking(eid, '', k, '', source(eid)).filter(x => x.place <= (e.top || 3));
    return w.length ? `<div class="card"><h3>${t}</h3><ol>${w.map(x => `<li><span class="pl p${x.place}">${x.place}</span><span>${esc(x.r.name)}<br><span class="soft small">${clock(x.sec)}, ${x.n} course${x.n > 1 ? 's' : ''}</span></span></li>`).join('')}</ol></div>` : '';
  }).join('') || '<p>No one finished a course in this race.</p>';

  $('clist').innerHTML = segs().map(([id, s]) => `<div class="card course"><h3>${esc(s.name)}</h3>${s.line ? profile(JSON.parse(s.line), color(id)) + `<span>${miles(s.metres)}${s.up != null ? `, about ${feet(s.up)} up and ${feet(s.down)} down` : ''}</span>` : `<span class="soft">${s.metres ? miles(s.metres) : 'Course line not set yet'}</span>`}${mapLink(s.strava)}${s.note ? `<span class="soft">${esc(s.note)}</span>` : ''}</div>`).join('') || '<p>No courses yet.</p>';
  drawMine(); if (lead) drawDesk();
}

const target = () => lead && $('who').value ? $('who').value : me;
let shownFor;
function drawMine() {
  $('whobox').hidden = !lead;
  if (lead) fill('who', [['', 'Me'], ...Object.entries(data.riders).filter(r => r[0] !== me).map(([id, r]) => [id, r.name]), ['new', 'Add another rider']], $('who').value);
  const id = target(), r = data.riders[id];
  $('regtitle').textContent = r ? 'Registered' : 'Register'; $('regbtn').textContent = r ? 'Save changes' : 'Register';
  const key = id + (r ? 1 : 0);
  if (shownFor !== key) { shownFor = key; if (r) { $('rname').value = r.name; $('rcat').value = r.cat; $('rage').value = r.age; $('rok').checked = true; } else if (id !== me) { $('regform').querySelectorAll('input').forEach(x => { x.value = ''; x.checked = false; }); $('rcat').value = $('rage').value = ''; } }
  $('file').disabled = busy;
}

let deskFor;
function drawDesk() {
  $('desk').hidden = $('desklink').hidden = false;
  fill('eid', [...events().map(([id, e]) => [id, e.name]), ['new', 'New race']], $('eid').value || eventId());
  const id = $('eid').value, e = data.events[id], key = id + '|' + JSON.stringify(e || 0) + segs().map(s => s[0] + s[1].name);
  if (deskFor !== key) {
    deskFor = key;
    $('en').value = e?.name || ''; $('es').value = e?.start || today(); $('ee').value = e?.end || ''; $('etop').value = e?.top || 3;
    $('esegs').innerHTML = segs().map(([k, s]) => `<label class="tick"><input type="checkbox" value="${esc(k)}" ${!e || e.courses?.includes(k) ? 'checked' : ''}><span>${esc(s.name)}${s.line ? '' : ' (line not set)'}</span>${mapLink(s.strava)}</label>`).join('') || '<p class="soft">Set a course line first.</p>';
  }
  $('close').textContent = e?.closed ? 'Reopen race' : 'Close race and show awards'; $('close').disabled = $('copy').disabled = !e;
  fill('cseg', [...segs().map(([k, s]) => [k, s.name + (s.line ? ' (replaces its line and clears its times)' : '')]), ['new', 'New course']], $('cseg').value);
  $('cnamebox').hidden = $('cseg').value !== 'new';
  drawLibrary();
  $('rlist').innerHTML = Object.entries(data.riders).map(([k, r]) => `<div><b>${esc(r.name)}</b><span class="soft">${esc(r.cat)}, ${esc(r.age)}</span><button class="btn alt" data-del="${esc(k)}">Remove</button></div>`).join('') || '<p class="soft">No one has registered yet.</p>';
}

let libFor;
function drawLibrary() {
  const q = $('lq').value.trim().toLowerCase(), used = Object.fromEntries(segs().filter(s => s[1].strava).map(([k, s]) => [s.strava, [k, s]]));
  const all = { ...data.library };
  for (const id in used) all[id] ??= { name: used[id][1].name };
  const html = Object.entries(all).filter(x => x[1].name.toLowerCase().includes(q)).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, s]) => {
    const u = used[id];
    return `<div><b>${esc(s.name)}</b>${mapLink(id)}${!u ? `<button class="btn alt" data-add="${esc(id)}">Add as course</button>` : u[1].line ? '<span class="soft">Course</span>' : `<button class="btn alt" data-off="${esc(u[0])}">Take off courses</button>`}</div>`;
  }).join('') || '<p class="soft">No segments match.</p>';
  if (libFor !== html) { libFor = html; $('llist').innerHTML = html; }
}

const fail = e => e?.code === 'invalid_argument' ? 'You can look but not save here. Ask a lead for access.' : 'That did not save. Check your connection and try again.';
async function save(id, fn, done) {
  if (!db) return say(id, 'This is a preview, so nothing is saved.', true);
  if (busy) return;
  busy = true; say(id, 'Saving…');
  try { await fn(); say(id, done); } catch (e) { console.error(e); say(id, fail(e), true); }
  busy = false; drawMine();
}

$('wood').onclick = e => { const b = e.target.closest('.trunk'); if (!b) return; $('fcourse').value = $('fcourse').value === b.dataset.c ? '' : b.dataset.c; draw(); };
for (const id of ['fcourse', 'fcat', 'fage']) $(id).onchange = draw;
$('fevent').onchange = () => { chosen = $('fevent').value; draw(); };
$('table').onclick = e => { if (e.target.closest('[data-sample]')) { sample = !sample; draw(); } };
$('who').onchange = () => { say('regmsg', ''); say('upmsg', ''); $('found').innerHTML = ''; drawMine(); };

$('regform').onsubmit = ev => {
  ev.preventDefault();
  const rider = { name: $('rname').value.trim(), cat: $('rcat').value, age: $('rage').value };
  if (!rider.name) return say('regmsg', 'Enter a name for the leaderboard.', true);
  let id = target(); const isNew = id === 'new';
  if (isNew) id = 'guest-' + crypto.randomUUID().slice(0, 12);
  if (!id) return say('regmsg', 'This is a preview, so nothing is saved.', true);
  save('regmsg', async () => { await db.doc('riders/' + id).set(rider); if (isNew) { data.riders[id] = rider; drawMine(); $('who').value = id; } }, 'Saved. You can add a ride now.');
};

$('file').onchange = async () => {
  const f = $('file').files[0], id = target(), eid = eventId(), e = data.events[eid];
  $('found').innerHTML = ''; if (!f) return;
  if (!e) return say('upmsg', 'There is no race to add this to yet.', true);
  if (e.closed) return say('upmsg', 'This race is closed. Pick another one above.', true);
  say('upmsg', 'Reading the ride…');
  try {
    const ride = await readRide(f), day = nyDay(ride[0][2]), about = `Read a ${miles(lineLength(ride))} ride from ${nice(day)}`;
    // A lead's own ride can carry start and finish points picked out for courses with no line yet
    const setup = lead ? marksIn(ride) : [];
    if (setup.length) {
      for (const m of setup) await putCourse(m.id, cutCourse(ride, m.from, m.to));
      const fresh = await Promise.all(setup.map(m => db.doc('segments/' + m.id).get()));
      fresh.forEach(x => { data.segments = { ...data.segments, [x.id]: x.data() }; });
    }
    const also = setup.length ? ` This ride also set the course line${setup.length > 1 ? 's' : ''} for ${setup.map(m => data.segments[m.id].name).join(', ')}.` : '';
    const list = inRace(e).filter(([, s]) => s.line), unset = inRace(e).length - list.length;
    if (!list.length) return say('upmsg', `${about}. The file works, but the courses have no start and finish lines yet, so it can't be timed.`, true);
    if (day < e.start || day > e.end) return say('upmsg', `${about}. That's outside this race's dates.${also}`, true);
    const hits = list.map(([k, s]) => ({ k, s, laps: findPasses(ride, JSON.parse(s.line)).filter(p => nyDay(p.start) >= e.start && nyDay(p.start) <= e.end) })).filter(h => h.laps.length);
    if (!hits.length) return say('upmsg', `${about}. It has no full pass of a race course${unset ? `, but ${unset} of the courses can't be checked until their lines are set` : ''}.`, true);
    const member = !!data.riders[id], ref = member && db ? db.doc('results/' + id) : null, snap = ref && await ref.get();
    const old = snap?.exists ? snap.data().events?.[eid] || {} : {}, put = {};
    $('found').innerHTML = hits.map(({ k, s, laps }) => {
      const b = laps.reduce((a, p) => p.seconds < a.seconds ? p : a), was = (old[k]?.v || 0) === (s.v || 0) ? old[k]?.sec : null, better = was == null || b.seconds < was;
      if (better) put[k] = { sec: b.seconds, at: Math.round(b.start), v: s.v || 0 };
      return `<div><span class="sw" style="background:${color(k)}"></span><b>${esc(s.name)}</b><span>${clock(b.seconds)}${laps.length > 1 ? `, best of ${laps.length}` : ''}</span><span class="soft">${!member ? 'Not saved' : was == null ? 'First time saved' : better ? `Faster by ${was - b.seconds} s` : `Your best is still ${clock(was)}`}</span></div>`;
    }).join('');
    if (!member) return say('upmsg', `${about}. To put these times on the leaderboard, register, then choose the file again.${also}`);
    if (!Object.keys(put).length) return say('upmsg', `${about}. No new best times.${also}`);
    await save('upmsg', () => snap.exists ? ref.update({ events: { [eid]: put } }) : ref.set({ events: { [eid]: put } }), `${about}. Your times are on the leaderboard.${also}`);
  } catch (x) { console.error(x); say('upmsg', x.code ? fail(x) : x.message, true); }
  finally { $('file').value = ''; }
};

// Leads desk
$('eid').onchange = () => { say('emsg', ''); drawDesk(); };
const span = f => { const d = new Date(($('es').value || today()) + 'T12:00'); f(d); d.setDate(d.getDate() - 1); $('ee').value = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
$('wk').onclick = () => span(d => d.setDate(d.getDate() + 7));
$('mo').onclick = () => span(d => { const n = d.getDate(); d.setMonth(d.getMonth() + 1); if (d.getDate() !== n) d.setDate(1); });
$('eform').onsubmit = ev => {
  ev.preventDefault();
  const courses = [...$('esegs').querySelectorAll(':checked')].map(x => x.value), start = $('es').value, end = $('ee').value;
  if (end < start) return say('emsg', 'The last day is before the first day.', true);
  if (!courses.length) return say('emsg', 'Pick at least one course.', true);
  const id = $('eid').value === 'new' ? 'race-' + crypto.randomUUID().slice(0, 8) : $('eid').value;
  save('emsg', async () => { await db.doc('events/' + id).set({ name: $('en').value.trim() || 'Greenbelt race', start, end, top: +$('etop').value, courses, closed: !!data.events[id]?.closed }); }, 'Race saved.');
};
$('close').onclick = () => { const id = $('eid').value, c = !data.events[id].closed; save('emsg', () => db.doc('events/' + id).update({ closed: c }), c ? 'Race closed. Awards are showing at the top.' : 'Race reopened.').then(() => { chosen = id; draw(); }); };
$('copy').onclick = async () => {
  const id = $('eid').value, e = data.events[id], out = [`${e.name}: ${e.closed ? 'final' : 'provisional'} results`, `${nice(e.start)} to ${nice(e.end)}`];
  for (const [t, k] of [['Overall', ''], ['Women', 'Women'], ['Men', 'Men'], ['Open', 'Open']]) { const w = ranking(id, '', k, '', source(id)).filter(x => x.place <= (e.top || 3)); if (w.length) out.push('', t, ...w.map(x => `${x.place}. ${x.r.name}, ${clock(x.sec)} (${x.n} of ${inRace(e).length} courses)`)); }
  try { await navigator.clipboard.writeText(out.join('\n')); say('emsg', 'Results copied. Paste them into an email or group chat.'); } catch { say('emsg', 'Copying was blocked by the browser.', true); }
};
$('lq').oninput = drawLibrary;
$('llist').onclick = e => {
  const add = e.target.closest('[data-add]')?.dataset.add, off = e.target.closest('[data-off]')?.dataset.off;
  if (add) save('lmsg', () => db.doc('segments/seg-' + add).set({ name: data.library[add].name, strava: add, order: Math.max(0, ...segs().map(s => s[1].order || 0)) + 1 }), 'Added. Next, set its course line, then tick it under Race setup.');
  if (off) save('lmsg', async () => {
    for (const [id, ev] of events()) if (ev.courses?.includes(off)) await db.doc('events/' + id).update({ courses: ev.courses.filter(c => c !== off) });
    await db.doc('segments/' + off).delete();
  }, 'Taken off the course list.');
};
$('lform').onsubmit = ev => {
  ev.preventDefault();
  const id = $('lurl').value.match(/segments\/(\d+)/)?.[1] || $('lurl').value.trim().match(/^\d+$/)?.[0], name = $('lname').value.trim();
  if (!id) return say('lmsg', 'Paste a link like strava.com/segments/12345.', true);
  if (!name) return say('lmsg', 'Enter a name for the segment.', true);
  save('lmsg', async () => { await db.doc('library/' + id).set({ name }); $('lform').reset(); }, 'Added to the library.');
};
let armed = null;
$('rlist').onclick = e => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  if (armed !== b.dataset.del) { armed = b.dataset.del; b.textContent = 'Remove rider and times?'; return; }
  const id = armed; armed = null;
  save('emsg', async () => { await db.doc('results/' + id).delete(); await db.doc('riders/' + id).delete(); }, 'Rider removed.');
};

const putCourse = (id, course, extra) => { const s = data.segments[id] || { order: segs().length }; return db.doc('segments/' + id).set({ ...s, ...extra, metres: course.metres, up: course.up, down: course.down, line: JSON.stringify(course.line), v: (s.v || 0) + 1 }); };
function drawCut() {
  if (!cutRide) return;
  const a = Math.min(+$('ca').value, +$('cb').value), b = Math.max(+$('ca').value, +$('cb').value), P = cutRide, el = $('cutmap');
  const la = P.map(p => p[0]), lo = P.map(p => p[1]), min = x => x.reduce((m, v) => Math.min(m, v)), max = x => x.reduce((m, v) => Math.max(m, v));
  const k = Math.cos(la[0] * Math.PI / 180), part = P.slice(a, b + 1), box = part.length > 5 && b - a < P.length * .4 ? part : P;
  const y0 = min(box.map(p => p[0])), y1 = max(box.map(p => p[0])), x0 = min(box.map(p => p[1])), x1 = max(box.map(p => p[1]));
  const W = el.clientWidth || 300, H = 240, z = Math.min((W - 50) / ((x1 - x0) * k || 1e-6), (H - 50) / (y1 - y0 || 1e-6));
  const xy = p => ((p[1] - (x0 + x1) / 2) * k * z + W / 2).toFixed(1) + ',' + (H / 2 - (p[0] - (y0 + y1) / 2) * z).toFixed(1), [s, f] = [P[a], P[b]].map(p => xy(p).split(','));
  el.innerHTML = `<polyline points="${P.map(xy).join(' ')}" fill="none" stroke="#547866" stroke-width="2"/><polyline points="${part.map(xy).join(' ')}" fill="none" stroke="#ffd43a" stroke-width="5"/><circle cx="${s[0]}" cy="${s[1]}" r="7" fill="#7be08f"/><circle cx="${f[0]}" cy="${f[1]}" r="7" fill="#ff7a66"/>`;
  $('cinfo').textContent = `Start at ${clock(P[a][2] - P[0][2])}, finish at ${clock(P[b][2] - P[0][2])} into the ride. ${miles(lineLength(part))}, ridden in ${clock(P[b][2] - P[a][2])}.`;
}
$('ca').oninput = $('cb').oninput = drawCut;
$('cseg').onchange = drawDesk;
const marksIn = ride => (marks?.list || []).filter(m => data.segments[m.id] && !data.segments[m.id].line && m.from >= ride[0][2] - 60 && m.to <= ride.at(-1)[2] + 60);
let hints = [];
$('cfile').onchange = async () => {
  const f = $('cfile').files[0]; if (!f) return;
  say('cmsg', 'Reading the ride…'); $('suggest').hidden = $('cutter').hidden = true;
  try {
    cutRide = await readRide(f);
    const n = cutRide.length - 1; $('ca').max = $('cb').max = n; $('ca').value = 0; $('cb').value = n;
    $('cutter').hidden = false; drawCut();
    hints = marksIn(cutRide);
    $('suggest').hidden = !hints.length;
    $('sugtext').textContent = `This ride already has start and finish points picked out for ${hints.map(m => data.segments[m.id].name).join(', ')}.`;
    say('cmsg', '');
  } catch (x) { say('cmsg', x.message, true); }
};
$('sugbtn').onclick = () => save('cmsg', async () => { for (const m of hints) await putCourse(m.id, cutCourse(cutRide, m.from, m.to)); $('suggest').hidden = true; }, 'Courses set. Riders can be timed on them now.');
$('csave').onclick = () => {
  let id = $('cseg').value, course; const name = $('cname').value.trim();
  if (id === 'new' && !name) return say('cmsg', 'Give the new course a name.', true);
  const a = Math.min(+$('ca').value, +$('cb').value), b = Math.max(+$('ca').value, +$('cb').value);
  try { course = cutCourse(cutRide, cutRide[a][2], cutRide[b][2]); } catch (x) { return say('cmsg', x.message, true); }
  if (id === 'new') id = 'course-' + crypto.randomUUID().slice(0, 8); 
  save('cmsg', () => putCourse(id, course, $('cseg').value === 'new' ? { name } : {}), 'Course saved. Tick it under Race setup to use it.');
};

// Shown to people with no account or no access to saved data: sample riders only, nothing is stored
function demo() {
  if (db) return;
  const d = new Date(), ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  data.segments = { c1: { name: 'Carousel Sprint', order: 1, strava: '39645987', metres: 1244 }, c2: { name: 'Heyerdown', order: 2, strava: '42289810', metres: 1153 }, c3: { name: 'Golf Pwt Dont Take My Trail Away', short: 'Golf Pwt', order: 3, strava: '36897543', metres: 1395 }, c4: { name: "Mike C's Little Secret", order: 4, strava: '37236893', metres: 1436 } };
  data.events = { demo: { name: 'Greenbelt segment race', start: ym + '-01', end: `${ym}-${last}`, courses: ['c1', 'c2', 'c3', 'c4'] } };
  sample = true; document.body.classList.add('demo'); draw();
  $('edates').textContent = 'Preview with made-up riders. To see the live race, accept your invitation and sign in to Claude.';
}

async function start() {
  const use = n => window.claude?.use ? window.claude.use(n).catch(() => null) : null;
  const late = setTimeout(() => { if (!document.body.classList.contains('demo')) $('edates').textContent = 'The race data can’t be reached right now. This page will update when it can.'; }, 12000);
  const early = LOCAL ? 0 : setTimeout(demo, 6000);
  const [d, user] = await Promise.all([use('db'), use('user')]);
  clearTimeout(early);
  if (!d) { clearTimeout(late); demo(); return; }
  if (document.body.classList.contains('demo')) { document.body.classList.remove('demo'); sample = false; data.events = {}; data.segments = {}; draw(); }
  db = d; me = await user?.id() ?? null; lead = !!(await user?.canEdit());
  if (me) db.doc(`data/users/${me}/marks`).get().then(s => { if (s.exists) marks = s.data(); }).catch(() => {});
  for (const name of Object.keys(data)) if (name !== 'library' || lead) db.collection(name).onSnapshot(s => {
    clearTimeout(late); data[name] = Object.fromEntries(s.docs.map(x => [x.id, x.data()])); draw();
  }, () => { clearTimeout(late); $('edates').textContent = 'The connection to the race data was lost. Reload to try again.'; });
}
draw(); start();
}
