'use strict';

/* ======================================================================
   Viaje a Europa 2026: a static itinerary PWA.
   All data lives in data/itinerary.json. Edit that file to update the trip.
   ====================================================================== */

const LOCALE = 'es-CR';
const DEVICE_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const HOUR_MS = 3600000;
const DAY_MS = 86400000;

const state = { data: null, days: [], view: 'dia', date: null, event: null, tzMode: 'local' };
const TZ_PREF_KEY = 'viaje.tzMode';
function savedTzMode() { try { return localStorage.getItem(TZ_PREF_KEY) === 'cr' ? 'cr' : 'local'; } catch { return 'local'; } }
function saveTzMode(m) { try { localStorage.setItem(TZ_PREF_KEY, m); } catch { /* private mode */ } }

/* ---------- Intl helpers ---------- */
const fmtCache = new Map();
function fmt(opts) {
  const key = JSON.stringify(opts);
  if (!fmtCache.has(key)) fmtCache.set(key, new Intl.DateTimeFormat(LOCALE, opts));
  return fmtCache.get(key);
}
const fmtTime = (ms, tz) => fmt({ timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
const fmtDayLong = (ms, tz) => fmt({ timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(ms);
const fmtDayShort = (ms, tz) => fmt({ timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(ms);
const fmtNum = (n) => new Intl.NumberFormat(LOCALE).format(n);

function partsIn(ms, tz) {
  const out = {};
  for (const p of fmt({ timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(ms)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return out;
}
function tzOffset(ms, tz) {
  const p = partsIn(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
/** Instant (ms) of local midnight for a YYYY-MM-DD date in a time zone. */
function zonedMidnight(dateKey, tz) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d);
  const guess = utc - tzOffset(utc, tz);
  return utc - tzOffset(guess, tz);
}
function dateKeyIn(ms, tz) {
  const p = partsIn(ms, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
function addDays(dateKey, n) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function diffDays(a, b) {
  const toUtc = (k) => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}
const noonOf = (dateKey) => zonedMidnight(dateKey, 'UTC') + 12 * HOUR_MS;

/* ---------- Small DOM helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICONS = {
  flight: '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:currentColor;stroke:none"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg>',
  connection: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  transfer: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v8M5 12h14M5 16h14v2H5zM8 18v2m8-2v2"/><circle cx="8.5" cy="14.5" r=".5"/><circle cx="15.5" cy="14.5" r=".5"/></svg>',
  airport: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16M6 20V9l6-4 6 4v11M10 20v-5h4v5"/></svg>',
  hotel: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19V6m0 8h18v5m0-5v-2a3 3 0 0 0-3-3h-7v5"/><circle cx="7" cy="10.5" r="2"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  route: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  left: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
  info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4m6-4v4"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  car: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 17h14v-5l-2-5H7l-2 5zM5 12h14M5 17v2m14-2v2"/><circle cx="8" cy="14.5" r=".6"/><circle cx="16" cy="14.5" r=".6"/></svg>',
  metro: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M8 21l2-4m6 4-2-4"/><circle cx="9" cy="14" r=".6"/><circle cx="15" cy="14" r=".6"/></svg>',
  train: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="3" width="12" height="14" rx="3"/><path d="M6 11h12M9 21l1.5-4m4.5 4-1.5-4M10 7h4"/><circle cx="9.5" cy="14" r=".6"/><circle cx="14.5" cy="14" r=".6"/></svg>',
  tour: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="13" rx="2"/><path d="M4 11h16M7 17v2m10-2v2M8 7h8"/><circle cx="8" cy="14" r=".6"/><circle cx="16" cy="14" r=".6"/></svg>',
  visit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6M5 10h14"/></svg>',
  external: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
};
const TYPE_LABEL = { flight: 'Vuelo', connection: 'Conexión', transfer: 'Traslado', airport: 'Aeropuerto', hotel: 'Hospedaje', train: 'Tren', visit: 'Visita', tour: 'Tour' };

const mapsSearch = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
/** Directions from the phone's current location. */
const mapsDir = (to, mode = 'transit') =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}&travelmode=${mode}`;
/** Opens the Uber app (or m.uber.com) with the destination filled in. */
function uberLink(p) {
  const q = ['action=setPickup', 'pickup=my_location'];
  if (p.lat != null) q.push(`dropoff[latitude]=${p.lat}`, `dropoff[longitude]=${p.lng}`);
  q.push(`dropoff[nickname]=${encodeURIComponent(p.name)}`, `dropoff[formatted_address]=${encodeURIComponent(p.address || p.maps)}`);
  return `https://m.uber.com/ul/?${q.join('&')}`;
}
/** “Pedir Uber” + “Google Maps” buttons for a destination place. */
function goButtons(p, { uber = true } = {}) {
  return `<div class="go-btns${uber ? '' : ' single'}">
    ${uber ? '' : '<!--'}<a class="primary uber" href="${uberLink(p)}" target="_blank" rel="noopener">${ICONS.car}<span>Pedir Uber</span></a>${uber ? '' : '-->'}
    <a class="btn" href="${mapsDir(p.maps)}" target="_blank" rel="noopener">${ICONS.route}<span>Ver ruta</span></a>
  </div>`;
}

/* ---------- Data ---------- */
async function loadData() {
  const res = await fetch('data/itinerary.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * Check-in / check-out events are generated from `hotels`, so a new lodging
 * only needs its entry there. `arriveAt` (optional) places the check-in block
 * when you actually expect to arrive; the official time is in the subtitle.
 */
function lodgingEvents(data) {
  const HALF_HOUR = 30 * 60000;
  const iso = (ms, tz) => {
    const off = tzOffset(ms, tz) / 60000;
    const sign = off >= 0 ? '+' : '-';
    const hh = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0');
    const mm = String(Math.abs(off) % 60).padStart(2, '0');
    return new Date(ms + off * 60000).toISOString().slice(0, 19) + `${sign}${hh}:${mm}`;
  };
  return (data.hotels || []).flatMap((h) => {
    const kind = h.kind || 'hospedaje';
    const host = h.host ? ` a ${h.host}` : '';
    const inMs = Date.parse(h.arriveAt || h.checkIn);
    const outMs = Date.parse(h.checkOut);
    const outDay = fmtDayLong(outMs, h.tz);
    // `leaveAt` (optional): when they really leave, if earlier than the official check-out
    const leaveMs = h.leaveAt ? Date.parse(h.leaveAt) : outMs;
    const early = leaveMs < outMs;
    return [
      {
        id: `checkin-${h.id}`, type: 'hotel', hotel: h.id, places: [h.place],
        title: `Check-in ${kind}`,
        subtitle: `${h.name.replace(/\s*\(.*\)$/, '')} · desde las ${fmtTime(Date.parse(h.checkIn), h.tz)}`,
        start: iso(inMs, h.tz), startTz: h.tz, end: iso(inMs + HALF_HOUR, h.tz), endTz: h.tz,
        tips: [
          h.host ? `Anfitrión: ${h.host}. Los mensajes y las reglas de la casa están en la app${h.kind ? ` de ${h.kind}` : ''}.` : null,
          `Check-out: ${outDay} a las ${fmtTime(outMs, h.tz)}.`,
          ...(h.notes || []),
        ].filter(Boolean),
      },
      {
        id: `checkout-${h.id}`, type: 'hotel', hotel: h.id, places: [h.place],
        title: `Check-out ${kind}`,
        subtitle: early
          ? `Salida a las ${fmtTime(leaveMs, h.tz)} · check-out oficial ${fmtTime(outMs, h.tz)}`
          : `${h.name.replace(/\s*\(.*\)$/, '')} · antes de las ${fmtTime(outMs, h.tz)}`,
        start: iso(leaveMs - HALF_HOUR, h.tz), startTz: h.tz, end: iso(leaveMs, h.tz), endTz: h.tz,
        tips: [
          early ? `Salen muy temprano. Avísele${host} el día anterior y pregunte dónde dejar las llaves.` : null,
          'Revise que no quede nada en la habitación, el baño ni cargadores en los enchufes.',
          early ? null : `Si necesitan dejar las maletas un rato más, pregúntele${host} por la app.`,
          h.host ? `Avísele${host} cuando salgan.` : null,
        ].filter(Boolean),
      },
    ];
  });
}

function prepare(data) {
  data.events = [...data.events.filter((e) => !String(e.id).startsWith('check')), ...lodgingEvents(data)];
  data.events.forEach((e) => {
    e.startMs = Date.parse(e.start);
    e.endMs = Date.parse(e.end);
    // Calendar dates as seen locally at departure / arrival
    e.startKey = dateKeyIn(e.startMs, e.startTz);
    e.endKey = dateKeyIn(e.endMs - 1, e.endTz);
    e.crStartKey = dateKeyIn(e.startMs, data.trip.homeTz);
    e.crEndKey = dateKeyIn(e.endMs - 1, data.trip.homeTz);
  });
  data.events.sort((a, b) => a.startMs - b.startMs);
  const days = [];
  const total = diffDays(data.trip.start, data.trip.end);
  for (let i = 0; i <= total; i++) {
    const key = addDays(data.trip.start, i);
    const cfg = data.days[key] || {};
    const tz = cfg.tz || data.trip.awayTz;
    const startMs = zonedMidnight(key, tz);
    const endMs = zonedMidnight(addDays(key, 1), tz);
    const events = data.events.filter((e) => e.startKey <= key && e.endKey >= key);
    const home = data.trip.homeTz;
    const cr = {
      tz: home,
      startMs: zonedMidnight(key, home),
      endMs: zonedMidnight(addDays(key, 1), home),
      events: data.events.filter((e) => e.crStartKey <= key && e.crEndKey >= key),
    };
    days.push({ key, index: i, tz, city: cfg.city || null, startMs, endMs, events, cr });
  }
  return days;
}

/** The day as shown in the current time-zone mode (local trip time or Costa Rica). */
function dv(d) {
  if (state.tzMode === 'cr') return { ...d.cr, sk: (e) => e.crStartKey, ek: (e) => e.crEndKey };
  return { tz: d.tz, startMs: d.startMs, endMs: d.endMs, events: d.events, sk: (e) => e.startKey, ek: (e) => e.endKey };
}
/** Time zone used to print an event time in the current mode. */
const showTz = (evTz) => (state.tzMode === 'cr' ? state.data.trip.homeTz : evTz);
const tzLong = (tz) => state.data.timezones[tz]?.long || tz;
const tzShort = (tz) => state.data.timezones[tz]?.short || '';
const place = (id) => state.data.places[id];
const todayKey = () => dateKeyIn(Date.now(), DEVICE_TZ);
const dayByKey = (key) => state.days.find((d) => d.key === key);

function defaultDate() {
  const t = todayKey();
  const { start, end } = state.data.trip;
  if (t < start) return start;
  if (t > end) return end;
  return t;
}

/* ---------- URL state ---------- */
function readUrl() {
  const q = new URLSearchParams(location.search);
  const v = q.get('v');
  state.view = ['internet', 'dia', 'resumen', 'viaje', 'aduanas'].includes(v) ? v : 'dia';
  const d = q.get('d');
  state.date = d && dayByKey(d) ? d : defaultDate();
  const e = q.get('e');
  state.event = e && state.data.events.some((x) => x.id === e) ? e : null;
  const h = q.get('h');
  state.tzMode = h === 'cr' ? 'cr' : h === 'local' ? 'local' : savedTzMode();
}
function urlFor({ view = state.view, date = state.date, event = null } = {}) {
  const q = new URLSearchParams();
  q.set('v', view);
  if (view === 'dia' && date) q.set('d', date);
  if (event) q.set('e', event);
  if (state.tzMode === 'cr') q.set('h', 'cr');
  return `?${q.toString()}`;
}
function go(next, { replace = false } = {}) {
  const url = urlFor(next);
  if (url === location.search) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', url);
  readUrl();
  render();
}

/* ---------- Header: status + clocks ---------- */
function renderStatus() {
  const { start, end } = state.data.trip;
  const t = todayKey();
  const total = diffDays(start, end) + 1;
  let text;
  if (t < start) {
    const n = diffDays(t, start);
    text = n === 1 ? 'Sale mañana' : `Faltan ${fmtNum(n)} días`;
  } else if (t > end) {
    text = 'Viaje terminado';
  } else {
    text = `Día ${fmtNum(diffDays(start, t) + 1)} de ${fmtNum(total)}`;
  }
  const range = `${fmt({ day: 'numeric', month: 'short', timeZone: 'UTC' }).format(noonOf(start))} – ${fmt({ day: 'numeric', month: 'short', timeZone: 'UTC' }).format(noonOf(end))}`;
  $('#status').textContent = `${range} · ${text}`;
}

function renderClocks() {
  const now = Date.now();
  const { homeTz, awayTz } = state.data.trip;
  $('#clocks').innerHTML = [
    ['cr', 'Costa Rica', homeTz],
    ['local', 'España', awayTz],
  ].map(([mode, label, tz]) => `<button type="button" class="clock" data-tz-mode="${mode}" aria-pressed="${state.tzMode === mode}">
      <span class="clock-l">${label}</span><span class="clock-t">${fmtTime(now, tz)}</span></button>`).join('');
}

/* ---------- Day strip / sidebar ---------- */
function renderDays() {
  const t = todayKey();
  const nav = $('#days');
  nav.hidden = state.view !== 'dia';
  nav.innerHTML = state.days.map((d) => {
    const noon = noonOf(d.key);
    const dow = fmt({ weekday: 'short', timeZone: 'UTC' }).format(noon).replace('.', '');
    const mon = fmt({ month: 'short', timeZone: 'UTC' }).format(noon).replace('.', '');
    const num = fmt({ day: 'numeric', timeZone: 'UTC' }).format(noon);
    const current = d.key === state.date ? ' aria-current="page"' : '';
    const n = dv(d).events.length;
    const label = `${fmtDayLong(noon, 'UTC')}${d.city ? `, ${d.city}` : ''}${n ? `, ${n} actividades` : ''}`;
    return `<a class="day-chip${d.key === t ? ' is-today' : ''}" href="${urlFor({ view: 'dia', date: d.key })}" data-date="${d.key}"${current} aria-label="${esc(label)}">
      <span class="dow">${esc(dow)}</span>
      <span class="dnum">${num}</span>
      <span class="dmon">${esc(mon)}</span>
      <span class="dcity${d.city ? '' : ' pending'}">${esc(d.city || 'Por definir')}</span>
      <span class="dot${n ? '' : ' off'}"></span>
    </a>`;
  }).join('');
  const active = nav.querySelector('[aria-current]');
  if (active && matchMedia('(max-width: 959px)').matches) {
    active.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' });
  }
}

function renderTabs() {
  document.querySelectorAll('.tabs a').forEach((a) => {
    const v = a.dataset.view;
    a.href = urlFor({ view: v, date: state.date });
    if (v === state.view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

/* ---------- Event text helpers ---------- */
function eventSubtitle(e) {
  if (e.type === 'flight') return [e.flight, e.airline].filter(Boolean).join(' · ');
  if (e.type === 'train') return [e.operator, e.train].filter(Boolean).join(' · ');
  return e.subtitle || '';
}
const sameClock = (ms, a, b) => tzOffset(ms, a) === tzOffset(ms, b);
const tzTag = (ms, tz, dayTz) => (sameClock(ms, tz, dayTz) ? '' : ` ${tzShort(tz)}`);
function timeRange(e, dayTz) {
  const a = showTz(e.startTz);
  const b = showTz(e.endTz);
  return `${fmtTime(e.startMs, a)}${tzTag(e.startMs, a, dayTz)} – ${fmtTime(e.endMs, b)}${tzTag(e.endMs, b, dayTz)}`;
}

function tzToggle() {
  const opt = (mode, label) => `<button type="button" data-tz-mode="${mode}" aria-pressed="${state.tzMode === mode}">${label}</button>`;
  return `<div class="tz-toggle" role="group" aria-label="Ver horas en">${ICONS.clock}${opt('local', 'Hora local')}${opt('cr', 'Hora CR')}</div>`;
}

/* ---------- View: Day ---------- */
function renderDayView() {
  const d = dayByKey(state.date);
  const V = dv(d);
  const noon = noonOf(d.key);
  const prev = state.days[d.index - 1];
  const next = state.days[d.index + 1];
  const t = todayKey();
  const showToday = t >= state.data.trip.start && t <= state.data.trip.end && t !== d.key;

  let html = `<div class="view-head">
    <div class="titles">
      <h2>${esc(fmtDayLong(noon, 'UTC'))}</h2>
      <p>Día ${d.index + 1} · ${esc(d.city || 'Por definir')} · ${esc(tzLong(V.tz))}</p>
    </div>
    <div class="head-actions">
      ${showToday ? `<a class="btn" href="${urlFor({ view: 'dia', date: t })}" data-date="${t}">Hoy</a>` : ''}
      ${tzToggle()}
      <a class="btn icon" href="${prev ? urlFor({ view: 'dia', date: prev.key }) : '#'}" ${prev ? `data-date="${prev.key}"` : 'aria-disabled="true" tabindex="-1"'} aria-label="Día anterior">${ICONS.left}</a>
      <a class="btn icon" href="${next ? urlFor({ view: 'dia', date: next.key }) : '#'}" ${next ? `data-date="${next.key}"` : 'aria-disabled="true" tabindex="-1"'} aria-label="Día siguiente">${ICONS.right}</a>
    </div>
  </div>`;

  if (!V.events.length) {
    html += `<div class="card empty">${ICONS.calendar}<strong>Aún no hay planes para este día</strong><p>Cuando se agregue el itinerario, aparecerá aquí.</p></div>`;
    $('#main').innerHTML = html;
    return;
  }

  const foreign = new Map();
  V.events.forEach((e) => {
    if (tzTag(e.startMs, showTz(e.startTz), V.tz)) foreign.set(tzShort(e.startTz), tzLong(e.startTz));
    if (tzTag(e.endMs, showTz(e.endTz), V.tz)) foreign.set(tzShort(e.endTz), tzLong(e.endTz));
  });
  if (state.tzMode === 'cr') {
    html += `<p class="day-note">${ICONS.info}<span>Está viendo las horas en <strong>hora de Costa Rica</strong>. Los textos de las actividades usan la hora local del lugar.</span></p>`;
  } else if (foreign.size) {
    const list = [...foreign].map(([s, l]) => `las que dicen <strong translate="no">${esc(s)}</strong> son ${esc(l)}`).join('; ');
    html += `<p class="day-note">${ICONS.info}<span>Las horas están en ${esc(tzLong(V.tz))}; ${list}.</span></p>`;
  }

  // Layout: assign simple side-by-side lanes for overlapping events
  const hourPx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hour')) || 56;
  const items = V.events.map((e) => {
    const s = Math.max(e.startMs, V.startMs);
    const en = Math.min(e.endMs, V.endMs);
    const minEnd = s + (20 / hourPx) * HOUR_MS; // block min-height in time units
    return { e, s, en: Math.max(en, minEnd), realEn: en, cutTop: V.sk(e) < d.key, cutBottom: V.ek(e) > d.key };
  });
  let cluster = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    const lanes = [];
    cluster.forEach((it) => {
      let lane = lanes.findIndex((end) => end <= it.s);
      if (lane === -1) { lane = lanes.length; lanes.push(0); }
      lanes[lane] = it.en;
      it.lane = lane;
    });
    cluster.forEach((it) => { it.lanes = lanes.length; });
    cluster = [];
  };
  items.forEach((it) => {
    if (it.s >= clusterEnd) { flush(); clusterEnd = -Infinity; }
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.en);
  });
  flush();

  const hours = Array.from({ length: 24 }, (_, h) =>
    `<div class="hour" style="top:${h * hourPx}px"><span>${String(h).padStart(2, '0')}:00</span></div>`).join('');

  const blocks = items.map((it) => {
    const top = ((it.s - V.startMs) / HOUR_MS) * hourPx;
    const height = Math.max(((it.realEn - it.s) / HOUR_MS) * hourPx - 2, 26);
    const width = 100 / it.lanes;
    const compact = height < 44;
    const showSub = height >= 76;
    const e = it.e;
    const cls = ['ev', compact && 'compact', it.cutTop && 'cut-top', it.cutBottom && 'cut-bottom', e.priority && 'priority'].filter(Boolean).join(' ');
    const sub = eventSubtitle(e);
    return `<button type="button" class="${cls}" data-type="${e.type}" data-event="${e.id}"
        style="top:${top + 1}px;height:${height}px;left:calc(${it.lane * width}% + 4px);width:calc(${width}% - 8px)">
      ${it.cutTop ? '<span class="cont">↑ Salió el día anterior</span>' : ''}
      <span class="ev-title">${ICONS[e.type] || ''}<span>${e.priority ? '★ ' : ''}${esc(e.title)}</span></span>
      <span class="ev-time">${esc(timeRange(e, V.tz))}${e.suggested ? ' · sugerido' : ''}</span>
      ${sub && showSub ? `<span class="ev-sub" translate="no">${esc(sub)}</span>` : ''}
      ${it.cutBottom ? '<span class="cont">Continúa al día siguiente ↓</span>' : ''}
    </button>`;
  }).join('');

  const now = Date.now();
  const nowLine = now >= V.startMs && now < V.endMs
    ? `<div class="now-line" style="top:${((now - V.startMs) / HOUR_MS) * hourPx}px" aria-hidden="true"></div>` : '';

  html += `<div class="card grid-wrap"><div class="grid" aria-label="Horario del día">${hours}${blocks}${nowLine}</div></div>`;
  $('#main').innerHTML = html;
}

function scrollDayIntoView() {
  if (state.view !== 'dia') return;
  window.scrollTo({ top: 0, behavior: 'instant' });
  const target = $('.now-line') || $('.ev');
  const wrap = $('.grid-wrap');
  if (!target || !wrap) return;
  const y = Math.max(target.offsetTop - 70, 0); // a bit of context above
  if (matchMedia('(min-width: 960px)').matches) {
    wrap.scrollTop = y;
  } else if (y > 120) {
    const gridTop = wrap.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: gridTop + y - 150, behavior: 'instant' });
  }
}

/* ---------- View: Whole trip ---------- */
function renderTripView() {
  const t = todayKey();
  const out = [];
  let gap = [];
  const flushGap = () => {
    if (!gap.length) return;
    const a = fmtDayShort(noonOf(gap[0].key), 'UTC');
    const b = fmtDayShort(noonOf(gap[gap.length - 1].key), 'UTC');
    out.push(`<a class="card agenda-gap" href="${urlFor({ view: 'dia', date: gap[0].key })}" data-date="${gap[0].key}">${ICONS.calendar}<span>${gap.length === 1 ? esc(a) : `${esc(a)} – ${esc(b)}`} · ${fmtNum(gap.length)} ${gap.length === 1 ? 'día' : 'días'} por definir</span></a>`);
    gap = [];
  };
  state.days.forEach((d) => {
    const V = dv(d);
    if (!V.events.length && !d.city) { gap.push(d); return; }
    flushGap();
    const items = V.events.map((e) => {
      const startsHere = V.sk(e) === d.key;
      const time = startsHere ? fmtTime(e.startMs, showTz(e.startTz)) : '↑';
      const detail = startsHere
        ? `${timeRange(e, V.tz)}${eventSubtitle(e) ? ` · ${eventSubtitle(e)}` : ''}`
        : `Continúa · llega ${fmtTime(e.endMs, showTz(e.endTz))}${tzTag(e.endMs, showTz(e.endTz), V.tz)}`;
      return `<li><button type="button" class="agenda-item" data-type="${e.type}" data-event="${e.id}">
        <span class="t">${time}</span>
        <span class="body${e.priority ? ' priority' : ''}"><strong>${e.priority ? '★ ' : ''}${esc(e.title)}</strong><span>${esc(detail)}</span></span>
      </button></li>`;
    }).join('');
    out.push(`<article class="card agenda-day${d.key === t ? ' is-today' : ''}">
      <header><a href="${urlFor({ view: 'dia', date: d.key })}" data-date="${d.key}">
        <h3>${esc(fmtDayLong(noonOf(d.key), 'UTC'))}</h3><span class="city">${esc(d.city || 'Por definir')}</span>
      </a>${d.key === t ? '<span class="tag">Hoy</span>' : ''}</header>
      ${items ? `<ul class="agenda-list">${items}</ul>` : '<p class="agenda-empty">Sin planes todavía.</p>'}
    </article>`);
  });
  flushGap();

  $('#main').innerHTML = `<div class="view-head"><div class="titles">
      <h2>Todo el viaje</h2>
      <p>${fmtNum(state.days.length)} días · Toque una actividad para ver detalles y mapas</p>
    </div><div class="head-actions">${tzToggle()}</div></div>
    <div class="agenda">${out.join('')}</div>`;
}

/* ---------- View: Summary ---------- */
function renderSummaryView() {
  const t = todayKey();
  const stages = state.data.stages || [];
  const fmtD = (k, o) => fmt({ ...o, timeZone: 'UTC' }).format(noonOf(k)).replace('.', '');
  const range = (a, b) => (a === b ? fmtD(a, { day: 'numeric', month: 'short' }) : `${fmtD(a, { day: 'numeric', month: 'short' })} – ${fmtD(b, { day: 'numeric', month: 'short' })}`);
  const row = (d) => {
    const cfg = state.data.days[d.key] || {};
    const items = cfg.summary || [];
    return `<li><a class="sum-row${d.key === t ? ' is-today' : ''}" href="${urlFor({ view: 'dia', date: d.key })}" data-date="${d.key}">
      <span class="sum-date"><span class="dow">${esc(fmtD(d.key, { weekday: 'short' }))}</span><span class="dnum">${fmtD(d.key, { day: 'numeric' })}</span><span class="dmon">${esc(fmtD(d.key, { month: 'short' }))}</span></span>
      <span class="sum-body">
        ${items.length ? items.map((x) => `<span class="sum-item${x.text.startsWith('★') ? ' prio' : ''}"><b class="num">${esc(x.t || '')}</b><span>${esc(x.text)}</span></span>`).join('') : `<span class="sum-item muted">${esc(d.city || 'Por definir')}</span>`}
      </span>
      ${ICONS.right}
    </a></li>`;
  };
  const used = new Set();
  const groups = stages.map((st) => {
    const days = state.days.filter((d) => d.key >= st.from && d.key <= st.to);
    days.forEach((d) => used.add(d.key));
    return `<section class="sum-stage">
      <header><h3>${esc(st.name)}</h3><span class="muted">${esc(range(st.from, st.to))}${st.note ? ` · ${esc(st.note)}` : ''}</span></header>
      <ol class="sum-list">${days.map(row).join('')}</ol>
    </section>`;
  });
  const rest = state.days.filter((d) => !used.has(d.key));
  if (rest.length) groups.push(`<section class="sum-stage"><ol class="sum-list">${rest.map(row).join('')}</ol></section>`);
  $('#main').innerHTML = `<div class="view-head"><div class="titles">
      <h2>Resumen del viaje</h2>
      <p>${esc(range(state.data.trip.start, state.data.trip.end))} · ${fmtNum(state.days.length)} días · Toque un día para ver el detalle</p>
    </div></div>
    <div class="card summary">${groups.join('')}</div>`;
}

/* ---------- View: Customs ---------- */
function renderCustomsView() {
  const flights = state.data.events.filter((e) => e.type === 'flight');
  const legs = ['ida', 'regreso'].map((leg) => ({ leg, flights: flights.filter((f) => f.leg === leg) }));
  const outbound = legs[0].flights;
  const inbound = legs[1].flights;

  // Schengen entry = arrival of the first flight that lands in Europe; exit = departure of the last flight leaving it
  const entry = outbound[0];
  const exit = inbound[inbound.length - 1];
  const entryKey = dateKeyIn(entry.endMs, entry.endTz);
  const exitKey = dateKeyIn(exit.startMs, exit.startTz);
  const stay = diffDays(entryKey, exitKey) + 1;

  const seg = (f) => `<div class="seg">
      <div><div class="code" translate="no">${esc(f.from)}</div>
        <div class="when">${fmtTime(f.startMs, f.startTz)}<small>${esc(fmtDayShort(f.startMs, f.startTz))} · ${esc(tzShort(f.startTz))}</small></div></div>
      <div class="mid">${ICONS.flight}<strong translate="no">${esc(f.flight)}</strong><span>${esc(f.duration)}</span></div>
      <div class="arrive"><div class="code" translate="no">${esc(f.to)}</div>
        <div class="when">${fmtTime(f.endMs, f.endTz)}<small>${esc(fmtDayShort(f.endMs, f.endTz))} · ${esc(tzShort(f.endTz))}</small></div></div>
    </div>`;
  const legCard = (title, list) => {
    const parts = [];
    list.forEach((f, i) => {
      if (i > 0) {
        const mins = Math.round((f.startMs - list[i - 1].endMs) / 60000);
        parts.push(`<p class="layover">Conexión en ${esc(place(f.from)?.city.split(',')[0] || f.from)}: ${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min</p>`);
      }
      parts.push(seg(f));
    });
    const first = list[0];
    const last = list[list.length - 1];
    return `<section class="card leg"><h3>${ICONS.flight}${title}</h3>
      <p>${esc(place(first.from)?.city)} → ${esc(place(last.to)?.city)} · ${esc(first.airline.split(' (')[0])}</p>
      ${parts.join('')}</section>`;
  };

  const hotels = state.data.hotels || [];
  const stayBox = (label, iso, tz) => {
    const ms = Date.parse(iso);
    return `<div><dt>${label}</dt><dd>${esc(fmtDayShort(ms, tz))}<small>${fmtTime(ms, tz)}</small></dd></div>`;
  };
  const hotelHtml = `<section class="card leg" data-type="hotel">
      <h3 class="hotel-h">${ICONS.hotel}Hospedaje</h3>
      <p>${hotels.length ? 'Dónde se van a hospedar.' : 'Pendiente de agregar.'}</p>
      ${hotels.map((h) => {
        const p = place(h.place);
        return `<div class="stay">
          <strong>${esc(h.name)}</strong>
          <span class="addr" translate="no">${esc(p.address)}</span>
          <dl class="facts">${stayBox('Entrada', h.checkIn, h.tz)}${stayBox('Salida', h.checkOut, h.tz)}</dl>
          <a class="place" href="${mapsSearch(p.maps)}" target="_blank" rel="noopener">${ICONS.pin}<span class="ptext"><strong>Ver en Google Maps</strong><span>${esc(p.city)}</span></span><span class="go">Mapa</span></a>
        </div>`;
      }).join('')}
    </section>`;

  $('#main').innerHTML = `<div class="view-head"><div class="titles">
      <h2>Aduanas y migración</h2>
      <p>Muestre esta pantalla si le preguntan por su viaje.</p>
    </div></div>
    <div class="customs">
      <section class="card customs-summary">
        <dl class="facts">
          <div><dt>Entrada a Europa</dt><dd>${esc(fmtDayShort(entry.endMs, entry.endTz))}<small>${esc(place(entry.to)?.name)}</small></dd></div>
          <div><dt>Salida de Europa</dt><dd>${esc(fmtDayShort(exit.startMs, exit.startTz))}<small>${esc(place(exit.from)?.name)}</small></dd></div>
          <div><dt>Estadía</dt><dd>${fmtNum(stay)} días<small>Turismo</small></dd></div>
        </dl>
        <p class="note">Migración se pasa en <strong>París</strong>, tanto al entrar como al salir. En Madrid no se pasa migración.</p>
        <p class="note">Los vuelos Madrid ⇄ Bruselas son dentro de Europa: no hay migración, pero lleve el pasaporte.</p>
      </section>
      ${legCard('Vuelo de regreso', inbound)}
      ${legCard('Vuelo de ida', outbound)}
      ${hotelHtml}
    </div>`;
}

/* ---------- Event detail sheet ---------- */
function renderSheet() {
  const sheet = $('#sheet');
  const e = state.event && state.data.events.find((x) => x.id === state.event);
  if (!e) { if (sheet.open) sheet.close(); return; }

  const home = state.data.trip.homeTz;
  const crEq = (ms, tz) => (sameClock(ms, tz, home) ? ''
    : `<small class="eq">En Costa Rica: ${fmtTime(ms, home)}${dateKeyIn(ms, home) !== dateKeyIn(ms, tz) ? ` (${esc(fmtDayShort(ms, home))})` : ''}</small>`);
  const sameDay = dateKeyIn(e.startMs, e.startTz) === dateKeyIn(e.endMs, e.endTz);
  const timeBox = (label, ms, tz, code) => `<div><dt>${label}${code ? ` · <span translate="no">${esc(code)}</span>` : ''}</dt>
    <dd>${fmtTime(ms, tz)}<small>${esc(fmtDayShort(ms, tz))} · ${esc(tzLong(tz))}</small>${crEq(ms, tz)}</dd></div>`;

  const isFlight = e.type === 'flight';
  const isRide = isFlight || e.type === 'train';
  const meta = isFlight
    ? [e.flight, e.airline, e.aircraft, e.cabin, e.duration && `Duración: ${e.duration}`].filter(Boolean)
    : e.type === 'train'
      ? [e.operator, e.train && `Tren ${e.train}`, e.cabin, e.duration && `Duración: ${e.duration}`].filter(Boolean)
      : [e.suggested && 'Hora sugerida', !sameDay && 'Termina otro día'].filter(Boolean);

  const placeLinks = (e.places || []).map((id) => {
    const p = place(id);
    if (!p) return '';
    return `<a class="place" href="${mapsSearch(p.maps)}" target="_blank" rel="noopener">${ICONS.pin}
      <span class="ptext"><strong>${esc(p.name)}</strong><span>${esc(p.address || p.city)}</span></span>
      <span class="go">Mapa</span></a>`;
  });
  const appLink = (l, sub) => `<a class="place" href="${esc(l.href)}" target="_blank" rel="noopener">${ICONS.external}<span class="ptext"><strong>${esc(l.label)}</strong><span>${esc(sub)}</span></span><span class="go">Abrir</span></a>`;
  const hotel = e.hotel && (state.data.hotels || []).find((h) => h.id === e.hotel);
  const links = e.links
    ? e.links.map((l) => appLink(l, l.sub || ''))
    : isFlight
    ? (state.data.links || []).map((l) => appLink(l, 'Tarjeta de embarque y reserva'))
    : hotel?.app ? [appLink(hotel.app, `Mensajes con ${hotel.host || 'el anfitrión'} y reglas de la casa`)] : [];

  let transport = '';
  if (e.transport) {
    const t = e.transport;
    const dest = place(t.to);
    transport = `<section class="transport">
      <h3 class="sec-title">Cómo llegar</h3>
      ${t.summary ? `<p>${esc(t.summary)}</p>` : ''}
      ${goButtons(dest, { uber: !t.noUber })}
      ${t.car?.length ? `<div class="mode">${ICONS.car}<div><strong>Uber o taxi</strong><ul>${t.car.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>` : ''}
      ${t.transit?.length ? `<div class="mode">${ICONS.metro}<div><strong>En metro${t.transitTime ? ` · ${esc(t.transitTime)}` : ''}</strong><ol>${t.transit.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div></div>` : ''}
    </section>`;
  } else if (e.type === 'hotel' && e.id.startsWith('checkin-') && e.places?.length) {
    const dest = place(e.places[0]);
    transport = `<section class="transport"><h3 class="sec-title">Ir al hospedaje</h3>${goButtons(dest)}</section>`;
  }

  sheet.dataset.type = e.type;
  sheet.innerHTML = `<div class="sheet-inner" data-type="${e.type}">
    <div class="sheet-head">
      <div><span class="tag">${TYPE_LABEL[e.type] || ''}</span>${e.priority ? ' <span class="tag prio">★ Prioridad</span>' : ''}<h2 id="sheet-title">${esc(e.title)}</h2>
        ${e.subtitle ? `<p class="muted">${esc(e.subtitle)}</p>` : ''}</div>
      <button type="button" class="icon-btn" data-close aria-label="Cerrar">${ICONS.close}</button>
    </div>
    ${e.alert ? `<p class="alert" role="note">${ICONS.info}<span>${esc(e.alert)}</span></p>` : ''}
    <dl class="times">
      ${timeBox(isRide ? 'Sale' : 'Inicio', e.startMs, e.startTz, isRide ? e.from : '')}
      ${timeBox(isRide ? 'Llega' : 'Fin', e.endMs, e.endTz, isRide ? e.to : '')}
    </dl>
    ${meta.length ? `<div class="meta">${meta.map((m) => `<span class="tag" translate="no">${esc(m)}</span>`).join('')}</div>` : ''}
    ${transport}
    ${e.sights?.length ? `<div><h3 class="sec-title">Qué ver</h3><div class="places">${e.sights.map((x) => `<a class="place sight" href="${mapsSearch(x.maps || x.name)}" target="_blank" rel="noopener">${ICONS.pin}<span class="ptext"><strong>${esc(x.name)}</strong><span>${esc(x.desc)}</span></span><span class="go">Mapa</span></a>`).join('')}</div></div>` : ''}
    ${placeLinks.length || links.length ? `<div><h3 class="sec-title">Lugares</h3><div class="places">${placeLinks.join('')}${links.join('')}</div></div>` : ''}
    ${e.tips?.length ? `<div class="tips"><h3>Qué saber</h3><ul>${e.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
  </div>`;
  if (!sheet.open) sheet.showModal();
}

/* ---------- Render ---------- */
let lastRendered = '';
/* ---------- Internet (Holafly eSIM) view ---------- */
// Drawn iPhone screens (illustrations, not screenshots). The row with `hl` gets a red circle and a label.
const IOS_ICONS = {
  avion: ['#ff9500', '<path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/>'],
  wifi: ['#007aff', '<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>'],
  bt: ['#007aff', '<path d="m7 7 10 10-5 4V3l5 4L7 17" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'],
  celular: ['#34c759', '<path d="M5 20v-4M10 20v-8M15 20V8M20 20V4" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/>'],
  bateria: ['#34c759', '<rect x="3" y="8" width="16" height="8" rx="2" fill="none" stroke="#fff" stroke-width="2"/><path d="M21 11v2" stroke="#fff" stroke-width="2"/>'],
};
function iosRow({ label, value = '', icon = '', toggle, chevron = false, check = false, hl = '' }) {
  const ic = icon ? `<span class="ios-ic" style="background:${IOS_ICONS[icon][0]}"><svg viewBox="0 0 24 24" fill="#fff">${IOS_ICONS[icon][1]}</svg></span>` : '';
  const right = toggle !== undefined
    ? `<span class="ios-tog${toggle ? ' on' : ''}"></span>`
    : `${value ? `<span class="ios-val">${value}</span>` : ''}${check ? '<span class="ios-check">✓</span>' : ''}${chevron ? '<span class="ios-chev">›</span>' : ''}`;
  return `<div class="ios-row${hl ? ' hl' : ''}">${ic}<span class="ios-label">${label}</span>${right}${hl ? `<span class="ios-tap">${hl}</span>` : ''}</div>`;
}
function iosShot({ title, back = '', groups, caption }) {
  const body = groups.map((g) => `${g.head ? `<div class="ios-head">${g.head}</div>` : ''}
      <div class="ios-group">${g.rows.map(iosRow).join('')}</div>
      ${g.foot ? `<div class="ios-foot">${g.foot}</div>` : ''}`).join('');
  return `<figure class="ios">
      <div class="ios-phone" aria-hidden="true">
        <div class="ios-status"><span>10:24</span><span class="ios-island"></span><span class="ios-sig">▂▄▆█ 4G</span></div>
        <div class="ios-nav">${back ? `<span class="ios-back">‹ ${back}</span>` : '<span></span>'}<span class="ios-title">${title}</span><span></span></div>
        ${body}
      </div>
      <figcaption>${caption}</figcaption>
    </figure>`;
}
function iosStatusShot(caption) {
  return `<figure class="ios">
      <div class="ios-phone ios-short" aria-hidden="true">
        <div class="ios-status big hl"><span>10:24</span><span class="ios-island"></span><span class="ios-sig">▂▄▆█ 4G</span></div>
        <div class="ios-home"><span class="ios-app" style="background:#25d366"></span><span class="ios-app" style="background:#34a853"></span><span class="ios-app" style="background:#007aff"></span><span class="ios-app" style="background:#ff9500"></span></div>
      </div>
      <figcaption>${caption}</figcaption>
    </figure>`;
}

function renderInternetView() {
  const step = (n, title, items, note = '', shots = []) => `<section class="card leg esim-step">
      <div class="esim-text">
        <h3><span class="esim-n">${n}</span>${title}</h3>
        <ol>${items.map((i) => `<li>${i}</li>`).join('')}</ol>
        ${note ? `<p class="note">${note}</p>` : ''}
      </div>
      ${shots.length ? `<div class="esim-shots">${shots.join('')}</div>` : ''}
      ${shots.length > 1 ? `<p class="esim-swipe">Deslice a la izquierda para ver los ${shots.length} pasos →</p>` : ''}
    </section>`;

  const lineRows = (activa, roaming, hl) => [
    { label: 'Activar esta línea', toggle: activa, hl: hl === 'activa' ? 'Encender' : '' },
    { label: 'Operador', value: 'Automático', chevron: true },
    { label: 'Roaming de datos', toggle: roaming, hl: hl === 'roaming' ? (roaming ? 'Encender' : 'Apagado') : '' },
    { label: 'Modo de datos', value: 'Estándar', chevron: true },
  ];

  $('#main').innerHTML = `<div class="view-head"><div class="titles">
      <h2>Internet en Europa (eSIM Holafly)</h2>
      <p>La eSIM ya está instalada en el iPhone. Solo hay que encenderla al llegar. Toque donde está el <strong class="esim-red">círculo rojo</strong>.</p>
    </div></div>
    <div class="customs">
      <section class="card customs-summary">
        <dl class="facts">
          <div><dt>Cuándo</dt><dd>Al aterrizar<small>En París, sáb 28 nov</small></dd></div>
          <div><dt>Qué incluye</dt><dd>Solo internet<small>No trae número de teléfono</small></dd></div>
        </dl>
        <p class="note">No la encienda en Costa Rica: el plan empieza a contar cuando se conecta en Europa. <strong>Nunca borre la eSIM</strong>; si se borra, no se puede volver a instalar.</p>
        <p class="note">Los dibujos son una guía. En su iPhone los nombres pueden cambiar un poco: la línea de Costa Rica puede decir “Principal” y la de Holafly “Holafly”, “Viaje” o “Secundaria”.</p>
      </section>
      ${step(1, 'Encender la eSIM de Holafly', [
        'Al aterrizar, quite el <strong>modo avión</strong>.',
        'Abra <strong>Ajustes</strong> (el engranaje gris) y toque <strong>Celular</strong> (en algunos iPhone dice <strong>Datos móviles</strong>).',
        'En la parte de <strong>SIM</strong>, toque la línea de <strong>Holafly</strong>.',
        'Encienda <strong>“Activar esta línea”</strong> (el botón se pone verde).',
      ], '', [
        iosShot({ title: 'Ajustes', groups: [{ rows: [
          { label: 'Modo avión', icon: 'avion', toggle: false },
          { label: 'Wi‑Fi', icon: 'wifi', value: 'No conectado', chevron: true },
          { label: 'Bluetooth', icon: 'bt', value: 'Activado', chevron: true },
          { label: 'Celular', icon: 'celular', chevron: true, hl: 'Tocar' },
          { label: 'Batería', icon: 'bateria', chevron: true },
        ] }], caption: 'a. Ajustes → Celular' }),
        iosShot({ title: 'Celular', back: 'Ajustes', groups: [
          { rows: [{ label: 'Datos celulares', value: 'Principal', chevron: true }] },
          { head: 'SIM', rows: [
            { label: 'Principal', value: 'Activado', chevron: true },
            { label: 'Holafly', value: 'Desactivado', chevron: true, hl: 'Tocar' },
          ] },
        ], caption: 'b. Toque la línea Holafly' }),
        iosShot({ title: 'Holafly', back: 'Celular', groups: [{ rows: lineRows(true, false, 'activa') }], caption: 'c. Encienda “Activar esta línea”' }),
      ])}
      ${step(2, 'Activar el roaming en la eSIM', [
        'En esa misma pantalla de la línea Holafly, encienda <strong>“Roaming de datos”</strong>.',
      ], 'Sin el roaming encendido la eSIM <strong>no funciona</strong>. En la eSIM de Holafly el roaming no tiene costo extra.', [
        iosShot({ title: 'Holafly', back: 'Celular', groups: [{ rows: lineRows(true, true, 'roaming') }], caption: 'Las dos en verde' }),
      ])}
      ${step(3, 'Usar Holafly para internet', [
        'Vuelva a <strong>Ajustes</strong> → <strong>Celular</strong>.',
        'Toque <strong>“Datos celulares”</strong> y elija <strong>Holafly</strong> (aparece la marca ✓).',
        'Apague <strong>“Permitir cambio de datos celulares”</strong>, para que el teléfono no use la línea de Costa Rica.',
      ], '', [
        iosShot({ title: 'Datos celulares', back: 'Celular', groups: [
          { rows: [
            { label: 'Principal' },
            { label: 'Holafly', check: true, hl: 'Elegir' },
          ] },
          { rows: [{ label: 'Permitir cambio de datos celulares', toggle: false, hl: 'Apagado' }],
            foot: 'Así el iPhone usa solo Holafly para internet.' },
        ], caption: 'Holafly con ✓ y el cambio apagado' }),
      ])}
      ${step(4, 'Proteger la línea de Costa Rica', [
        'En <strong>Ajustes</strong> → <strong>Celular</strong>, toque la línea de Costa Rica (<strong>Principal</strong>).',
        'Deje <strong>“Roaming de datos” apagado</strong> (gris) en esa línea.',
        'Puede dejar la línea encendida para recibir mensajes de texto (por ejemplo, códigos del banco).',
      ], 'Así evitan cobros de roaming de su operador de Costa Rica. Contestar llamadas normales en Europa puede tener costo: mejor use WhatsApp.', [
        iosShot({ title: 'Principal', back: 'Celular', groups: [{ rows: lineRows(true, false, 'roaming') }], caption: 'Línea de Costa Rica: roaming en gris' }),
      ])}
      ${step(5, 'Revisar que funciona', [
        'Arriba a la derecha debe ver las rayitas de señal y <strong>4G</strong> o <strong>5G</strong>.',
        'Abra WhatsApp o Google Maps y revise que carguen.',
      ], 'Si no hay internet: ponga el modo avión 10 segundos y quítelo. Si sigue sin funcionar, apague y encienda el iPhone. Revise de nuevo que el roaming de Holafly esté encendido.', [
        iosStatusShot('Señal y 4G arriba a la derecha'),
      ])}
      ${step(6, 'Al volver a Costa Rica', [
        'En <strong>Ajustes</strong> → <strong>Celular</strong> → <strong>Datos celulares</strong>, elija otra vez la línea de Costa Rica (<strong>Principal</strong>).',
        'Toque la línea de Holafly y apague <strong>“Activar esta línea”</strong>.',
      ], '', [
        iosShot({ title: 'Datos celulares', back: 'Celular', groups: [
          { rows: [
            { label: 'Principal', check: true, hl: 'Elegir' },
            { label: 'Holafly' },
          ] },
        ], caption: 'De vuelta a la línea de Costa Rica' }),
      ])}
      <p class="note">Las llamadas por WhatsApp funcionan con la eSIM. Las llamadas y mensajes normales siguen llegando a la línea de Costa Rica.</p>
    </div>`;
}

function render() {
  const key = `${state.view}|${state.date}|${state.tzMode}`;
  const viewChanged = key !== lastRendered;
  renderTabs();
  renderDays();
  if (viewChanged) {
    if (state.view === 'dia') renderDayView();
    else if (state.view === 'viaje') renderTripView();
    else if (state.view === 'resumen') renderSummaryView();
    else if (state.view === 'internet') renderInternetView();
    else renderCustomsView();
    const titles = { internet: 'Internet (eSIM)', dia: fmtDayLong(noonOf(state.date), 'UTC'), viaje: 'Todo el viaje', resumen: 'Resumen', aduanas: 'Aduanas' };
    document.title = `${titles[state.view]} · ${state.data.trip.title}`;
    if (state.view === 'dia') requestAnimationFrame(scrollDayIntoView);
    else window.scrollTo({ top: 0, behavior: 'instant' });
  }
  lastRendered = key;
  renderSheet();
}

/* ---------- Events ---------- */
function isPlainClick(ev) {
  return ev.button === 0 && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey && !ev.altKey;
}

document.addEventListener('click', (ev) => {
  const closeBtn = ev.target.closest('[data-close]');
  if (closeBtn) { closeBtn.closest('dialog').close(); return; }

  const tzBtn = ev.target.closest('[data-tz-mode]');
  if (tzBtn) {
    const mode = tzBtn.dataset.tzMode;
    if (mode === state.tzMode) return;
    state.tzMode = mode;
    saveTzMode(mode);
    history.replaceState(null, '', urlFor({ event: state.event }));
    renderClocks();
    render();
    return;
  }

  const evBtn = ev.target.closest('[data-event]');
  if (evBtn) { go({ view: state.view, date: state.date, event: evBtn.dataset.event }); return; }

  const link = ev.target.closest('a[href^="?"]');
  if (link && isPlainClick(ev)) {
    ev.preventDefault();
    if (link.getAttribute('aria-disabled') === 'true') return;
    const q = new URLSearchParams(link.getAttribute('href').slice(1));
    const view = q.get('v') || 'dia';
    const date = q.get('d') || state.date;
    go({ view, date }, { replace: view === state.view && state.view === 'dia' });
  }
});

// Clicking the dim backdrop closes a dialog
document.querySelectorAll('dialog').forEach((dlg) => {
  dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
});
// Closing the event sheet (Esc, X, backdrop) drops ?e= from the URL
$('#sheet').addEventListener('close', () => {
  if (state.event) { state.event = null; history.replaceState(null, '', urlFor()); }
});

window.addEventListener('popstate', () => { readUrl(); render(); });

document.addEventListener('keydown', (ev) => {
  if (state.view !== 'dia' || document.querySelector('dialog[open]')) return;
  if (ev.target.closest('input, textarea, select')) return;
  const d = dayByKey(state.date);
  if (ev.key === 'ArrowLeft' && state.days[d.index - 1]) go({ view: 'dia', date: state.days[d.index - 1].key }, { replace: true });
  if (ev.key === 'ArrowRight' && state.days[d.index + 1]) go({ view: 'dia', date: state.days[d.index + 1].key }, { replace: true });
});

/* ---------- Install (PWA) ---------- */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (ev) => {
  ev.preventDefault();
  deferredPrompt = ev;
  $('#install-native').hidden = false;
});
$('#install-open').addEventListener('click', () => $('#install').showModal());
$('#install-native').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('#install-native').hidden = true;
  $('#install').close();
});

const IS_LOCAL_DEV = ['localhost', '127.0.0.1'].includes(location.hostname);

if ('serviceWorker' in navigator) {
  if (IS_LOCAL_DEV) {
    // No offline cache while developing: every reload shows the latest files.
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));
    if (window.caches) caches.keys().then((keys) => keys.forEach((k) => caches.delete(k)));
  } else {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
}

/* ---------- Boot ---------- */
(async function boot() {
  try {
    state.data = await loadData();
  } catch (err) {
    $('#status').textContent = 'Sin conexión';
    $('#main').innerHTML = `<div class="card empty">${ICONS.info}<strong>No se pudo cargar el itinerario</strong><p>Conéctese a internet y recargue la página. Después funcionará sin conexión.</p></div>`;
    return;
  }
  state.days = prepare(state.data);
  readUrl();
  history.replaceState(null, '', urlFor({ event: state.event }));
  renderStatus();
  renderClocks();
  render();
  setInterval(() => {
    renderClocks();
    renderStatus();
    const line = $('.now-line');
    const d = dayByKey(state.date);
    if (line && d) line.style.top = `${((Date.now() - dv(d).startMs) / HOUR_MS) * (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hour')) || 56)}px`;
  }, 30000);
})();
