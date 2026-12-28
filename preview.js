// Stands in for the real database in the no-login preview. Everything stays in this browser.
window.STATIC_PREVIEW = true;
{
  const KEY = 'greenbelt-preview-v1', day = n => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
  const copy = x => JSON.parse(JSON.stringify(x));
  const seed = {
    'events/preview': { name: 'Greenbelt segment race', start: day(-90), end: day(30), top: 3, closed: false, courses: ['carousel', 'heyerdown', 'golf', 'mikec'] },
    'segments/carousel': { name: 'Carousel Sprint', order: 1, strava: '39645987', metres: 1244 },
    'segments/heyerdown': { name: 'Heyerdown', order: 2, strava: '42289810', metres: 1153 },
    'segments/golf': { name: 'Golf Pwt Dont Take My Trail Away', short: 'Golf Pwt', order: 3, strava: '36897543', metres: 1395 },
    'segments/mikec': { name: "Mike C's Little Secret", order: 4, strava: '37236893', metres: 1436 },
  };
  let mine = {};
  try { mine = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  // A lead's private test link carries start and finish times for setting the courses; they stay in this browser
  const m = location.hash.match(/^#setup-([\w-]+)$/);
  if (m) {
    const list = m[1].split('_').map(x => x.split('-')).filter(x => seed['segments/' + x[0]] && +x[1] && +x[2]).map(([id, from, to]) => ({ id, from: +from, to: +to }));
    if (list.length) mine['data/users/you/marks'] = { list };
    history.replaceState(null, '', location.pathname);
  }
  const store = () => { const o = { ...seed, ...mine }; for (const k in o) if (o[k] === null) delete o[k]; return o; };
  const watchers = new Set();
  const write = (path, v) => {
    mine[path] = v === null ? null : copy(v);
    try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch {}
    watchers.forEach(f => f());
  };
  if (m) write('data/users/you/marks', mine['data/users/you/marks'] ?? null);
  const merge = (a, b) => { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? merge(o[k] || {}, b[k]) : b[k]; return o; };
  const snap = path => { const v = store()[path]; return { id: path.split('/').pop(), exists: v !== undefined, data: () => v && copy(v) }; };
  const db = {
    doc: path => ({ get: async () => snap(path), set: async v => write(path, v), update: async v => write(path, merge(store()[path] || {}, v)), delete: async () => write(path, null) }),
    collection: name => ({ onSnapshot(next) {
      const f = () => next({ docs: Object.keys(store()).filter(k => k.startsWith(name + '/') && k.split('/').length === 2).map(snap) });
      watchers.add(f); setTimeout(f); return () => watchers.delete(f);
    } }),
  };
  const user = { id: async () => 'you', canEdit: async () => true };
  window.claude = { use: async n => n === 'db' ? db : n === 'user' ? user : null };
  addEventListener('DOMContentLoaded', () => {
    let sure = false;
    const b = document.getElementById('reset');
    b.onclick = () => {
      if (!sure) { sure = true; b.textContent = 'Clear everything you added?'; return; }
      try { localStorage.removeItem(KEY); } catch {}
      location.reload();
    };
  });
}
