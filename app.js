'use strict';
/* Kost & Løft – kalorier, protein og treningsdagbok. Alt lagres lokalt på enheten (localStorage). */

// ---------- Lagring ----------
const STORE_KEY = 'kostloft.v1';
const MEALS = [
  { key: 'frokost', label: 'Frokost' },
  { key: 'lunsj', label: 'Lunsj' },
  { key: 'middag', label: 'Middag' },
  { key: 'snacks', label: 'Snacks' },
];

function defaultState() {
  return {
    settings: { kcalGoal: 2500, proteinGoal: 150, apiKey: '', model: 'claude-opus-5-5' },
    foods: [],      // {id, name, kcal, protein, carbs, fat, portion}  (verdier per 100 g, portion i gram)
    meals: [],      // {id, name, items:[{foodId, grams}]}
    log: {},        // {'YYYY-MM-DD': {frokost:[entry], ...}}  entry: {id, foodId, name, grams, kcal, protein, carbs, fat} (per 100 g)
    templates: [
      { id: uid(), name: 'Styrke dag 1', exercises: [
        { name: 'Knebøy', sets: 4, reps: 6, rest: 180 },
        { name: 'Benkpress', sets: 4, reps: 6, rest: 180 },
        { name: 'Sittende roing', sets: 3, reps: 10, rest: 120 },
      ] },
    ],
    workouts: [],   // fullførte økter
    active: null,   // pågående økt
    rest: null,     // {end, total, exercise}
    weights: [],    // {date:'YYYY-MM-DD', kg}
    clipboard: null, // {from:'YYYY-MM-DD', meal, entries:[...]}
    activities: defaultActivities(), // {id, name, met}
  };
}

// MET-verdier (Compendium of Physical Activities, moderat intensitet). kcal = MET × kg × timer.
function defaultActivities() {
  return [
    { id: 'gatur', name: 'Gåtur', met: 3.5 },
    { id: 'langrenn', name: 'Langrenn', met: 9.0 },
    { id: 'loping', name: 'Løping', met: 9.8 },
    { id: 'sykling', name: 'Sykling', met: 7.5 },
  ];
}
let S;
try { S = Object.assign(defaultState(), JSON.parse(localStorage.getItem(STORE_KEY)) || {}); S.settings = Object.assign(defaultState().settings, S.settings); }
catch (e) { S = defaultState(); }
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(S)); }
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ---------- Hjelpere ----------
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; };
const r0 = n => Math.round(n);
const r1 = n => Math.round(n * 10) / 10;
const fmt = n => String(r1(n)).replace('.', ',');
function dateKey(d) { const z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; }
function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
function niceDate(k) {
  const today = dateKey(new Date());
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (k === today) return 'I dag';
  if (k === dateKey(y)) return 'I går';
  return parseKey(k).toLocaleDateString('no-NO', { weekday: 'short', day: 'numeric', month: 'short' });
}
function mmss(s) { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function food(id) { return S.foods.find(f => f.id === id); }
function dayLog(k) { if (!S.log[k]) S.log[k] = { frokost: [], lunsj: [], middag: [], snacks: [] }; if (!S.log[k].trening) S.log[k].trening = []; return S.log[k]; }
function bodyWeight() { const w = [...S.weights].sort((a, b) => a.date.localeCompare(b.date)); return w.length ? w[w.length - 1].kg : 80; }
function activitiesSorted() { return [...S.activities].sort((a, b) => a.name.localeCompare(b.name, 'no')); }
const burned = day => (day.trening || []).reduce((a, x) => a + x.kcal, 0);
function entryTotals(e) { const f = e.grams / 100; return { kcal: e.kcal * f, protein: e.protein * f, carbs: (e.carbs || 0) * f, fat: (e.fat || 0) * f }; }
function sumEntries(list) { return list.reduce((a, e) => { const t = entryTotals(e); a.kcal += t.kcal; a.protein += t.protein; a.carbs += t.carbs; a.fat += t.fat; return a; }, { kcal: 0, protein: 0, carbs: 0, fat: 0 }); }

// ---------- Navigasjon ----------
const UI = { tab: 'dagbok', date: dateKey(new Date()), foodSearch: '' };
function setTab(t) { UI.tab = t; render(); window.scrollTo(0, 0); }

function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === UI.tab));
  ({ dagbok: renderDiary, matvarer: renderFoods, trening: renderTraining, vekt: renderWeight, innstillinger: renderSettings })[UI.tab]();
  renderRest();
}

// ---------- Dagbok ----------
function renderDiary() {
  const day = dayLog(UI.date);
  const all = MEALS.flatMap(m => day[m.key]);
  const t = sumEntries(all);
  const burn = burned(day);
  const net = t.kcal - burn;
  const { kcalGoal, proteinGoal } = S.settings;
  $('#topbar').innerHTML = `<h1>${esc(niceDate(UI.date))}</h1>
    <div class="datenav"><button class="btn" data-action="claude">✨</button><button class="btn" data-action="calendar">📅</button><button class="btn" data-action="day" data-d="-1">‹</button>
    <button class="btn" data-action="day" data-d="0">I dag</button>
    <button class="btn" data-action="day" data-d="1">›</button></div>`;
  const pct = (v, g) => Math.min(100, g ? v / g * 100 : 0);
  let html = `<div class="card"><div class="summary">
    <div class="stat"><small class="muted">Kalorier${burn ? ' (netto)' : ''}</small><b>${r0(net)} <small class="muted">/ ${kcalGoal}</small></b>
      <div class="bar ${net > kcalGoal ? 'over' : ''}"><i style="width:${pct(Math.max(0, net), kcalGoal)}%"></i></div>
      <small class="muted">${net <= kcalGoal ? r0(kcalGoal - net) + ' igjen' : r0(net - kcalGoal) + ' over'}</small></div>
    <div class="stat"><small class="muted">Protein</small><b>${r0(t.protein)} g <small class="muted">/ ${proteinGoal} g</small></b>
      <div class="bar blue"><i style="width:${pct(t.protein, proteinGoal)}%"></i></div>
      <small class="muted">${t.protein < proteinGoal ? r0(proteinGoal - t.protein) + ' g igjen' : 'Mål nådd 💪'}</small></div>
  </div><small class="muted">${burn ? `Mat ${r0(t.kcal)} − trening ${r0(burn)} = ${r0(net)} kcal · ` : ''}Karbo ${r0(t.carbs)} g · Fett ${r0(t.fat)} g</small></div>`;
  for (const m of MEALS) {
    const list = day[m.key];
    const mt = sumEntries(list);
    html += `<div class="card"><h2>${m.label} <small>${r0(mt.kcal)} kcal · ${r0(mt.protein)} g prot</small></h2>`;
    if (!list.length) html += `<div class="empty">Ingenting ført ennå</div>`;
    for (const e of list) {
      const et = entryTotals(e);
      html += `<div class="row list-item" data-action="edit-entry" data-meal="${m.key}" data-id="${e.id}">
        <div class="grow"><div class="name">${e.quick ? '⚡ ' : ''}${esc(e.name)}</div><small class="muted">${e.quick ? 'anslag' : fmt(e.grams) + ' g'}</small></div>
        <div class="num">${r0(et.kcal)} kcal<br><small class="muted">${fmt(et.protein)} g prot</small></div></div>`;
    }
    const cb = S.clipboard;
    html += `<div class="btnrow"><button class="btn small" data-action="add-to-meal" data-meal="${m.key}">+ Legg til</button>
      ${list.length ? `<button class="btn small" data-action="copy-meal" data-meal="${m.key}">📋 Kopier</button>` : ''}
      ${cb ? `<button class="btn small blue" data-action="paste-meal" data-meal="${m.key}">📥 Lim inn</button>` : ''}
      ${list.length ? `<button class="btn small" data-action="save-as-meal" data-meal="${m.key}">Lagre som måltid</button>` : ''}</div></div>`;
  }
  html += `<div class="card"><h2>Trening <small>${burn ? '−' + r0(burn) + ' kcal' : ''}</small></h2>
    ${day.trening.length ? day.trening.map(x => `<div class="row list-item" data-action="edit-activity" data-id="${x.id}">
      <div class="grow"><div class="name">${esc(x.name)}</div><small class="muted">${x.minutes} min</small></div>
      <div class="num" style="color:var(--accent)">−${r0(x.kcal)} kcal</div></div>`).join('') : '<div class="empty">Ingen aktivitet ført</div>'}
    <div class="btnrow"><button class="btn small" data-action="add-activity">+ Legg til aktivitet</button></div></div>`;
  if (S.clipboard) {
    const c = S.clipboard; const lbl = MEALS.find(m => m.key === c.meal)?.label || '';
    html = `<div class="card" style="background:#1d2a3d"><div class="row" style="padding:0"><div class="grow"><small class="muted">Kopiert</small><br>
      <b>${esc(lbl)}, ${esc(niceDate(c.from).toLowerCase())}</b> <small class="muted">(${c.entries.length} matvarer · ${r0(sumEntries(c.entries).kcal)} kcal)</small></div>
      <button class="btn ghost" data-action="clear-clip">Tøm</button></div><small class="muted">Trykk «Lim inn» under måltidet du vil legge det i.</small></div>` + html;
  }
  $('#view').innerHTML = html;
}

function copyMeal(mealKey) {
  const list = dayLog(UI.date)[mealKey];
  S.clipboard = { from: UI.date, meal: mealKey, entries: list.map(e => ({ ...e })) };
  save(); render(); toast(`${MEALS.find(m => m.key === mealKey).label} kopiert`);
}
function pasteEntries(entries, dateK, mealKey) {
  const list = dayLog(dateK)[mealKey];
  entries.forEach(e => list.push({ ...e, id: uid() }));
  save();
}
function pasteMeal(mealKey) {
  const c = S.clipboard; if (!c) return;
  pasteEntries(c.entries, UI.date, mealKey);
  render(); toast(`Limt inn i ${MEALS.find(m => m.key === mealKey).label.toLowerCase()}`);
}

function openAddSheet(mealKey) {
  UI.addMeal = mealKey;
  UI.foodSearch = '';
  renderAddSheet();
}
function renderAddSheet() {
  const q = UI.foodSearch.trim().toLowerCase();
  const meals = S.meals.filter(m => m.name.toLowerCase().includes(q));
  const foods = S.foods.filter(f => f.name.toLowerCase().includes(q)).sort((a, b) => (b.used || 0) - (a.used || 0));
  const label = MEALS.find(m => m.key === UI.addMeal).label;
  const listHtml = `
    ${meals.length ? `<div class="section-title">Lagrede måltider</div>` + meals.map(m => {
      const t = mealTotals(m);
      return `<div class="row list-item" data-action="add-meal-items" data-id="${m.id}"><div class="grow"><div class="name">🍱 ${esc(m.name)}</div>
        <small class="muted">${m.items.length} matvarer</small></div><div class="num">${r0(t.kcal)} kcal<br><small class="muted">${fmt(t.protein)} g prot</small></div></div>`;
    }).join('') : ''}
    <div class="section-title">Matvarer</div>
    ${foods.length ? foods.map(f => `<div class="row list-item" data-action="pick-food" data-id="${f.id}"><div class="grow"><div class="name">${esc(f.name)}</div>
      <small class="muted">per 100 g</small></div><div class="num">${r0(f.kcal)} kcal<br><small class="muted">${fmt(f.protein)} g prot</small></div></div>`).join('')
      : `<div class="empty">${S.foods.length ? 'Ingen treff' : 'Ingen matvarer lagret ennå. Scan en etikett eller legg inn en ny.'}</div>`}`;
  if ($('#add-list')) { $('#add-list').innerHTML = listHtml; return; }
  const yd = parseKey(UI.date); yd.setDate(yd.getDate() - 1); const yk = dateKey(yd);
  const yList = (S.log[yk] || {})[UI.addMeal] || [];
  openSheet(`<h3>Legg til i ${label}<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
    ${yList.length ? `<button class="btn wide" data-action="copy-yesterday" style="margin:0 0 4px">↻ Samme ${label.toLowerCase()} som dagen før <small class="muted">(${yList.length} matvarer · ${r0(sumEntries(yList).kcal)} kcal)</small></button>` : ''}
    <div class="btnrow"><button class="btn primary" data-action="scan-new">📷 Scan etikett</button><button class="btn" data-action="new-food">+ Ny matvare</button></div>
    <button class="btn wide" data-action="quick-add">⚡ Hurtigtillegg (bare kalorier)</button>
    <div class="sticky-search"><input id="food-search" type="search" placeholder="Søk i matvarer og måltider" value="${esc(UI.foodSearch)}"></div>
    <div id="add-list">${listHtml}</div>`);
  $('#food-search').addEventListener('input', e => { UI.foodSearch = e.target.value; renderAddSheet(); });
}

function mealTotals(m) {
  return m.items.reduce((a, it) => { const f = food(it.foodId); if (f) { a.kcal += f.kcal * it.grams / 100; a.protein += f.protein * it.grams / 100; } return a; }, { kcal: 0, protein: 0 });
}

function amountSheet({ f, grams, onSave, onDelete, title }) {
  const portion = f.portion || 0;
  openSheet(`<h3>${esc(title || f.name)}<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
    <small class="muted">Per 100 g: ${r0(f.kcal)} kcal · ${fmt(f.protein)} g protein</small>
    <label>Mengde (gram)</label><input id="amt" type="text" inputmode="decimal" autocomplete="off" value="${grams}">
    <div class="chips">${[50, 100, 150, 200, 250].map(g => `<button class="chip" data-g="${g}">${g} g</button>`).join('')}
      ${portion ? `<button class="chip" data-g="${portion}">1 porsjon (${fmt(portion)} g)</button>` : ''}</div>
    <div class="card" style="background:var(--card2)"><div class="summary">
      <div class="stat"><small class="muted">Kalorier</small><b id="amt-k"></b></div>
      <div class="stat"><small class="muted">Protein</small><b id="amt-p"></b></div></div></div>
    <button class="btn primary wide" id="amt-save">Lagre</button>
    ${onDelete ? `<button class="btn danger wide" id="amt-del">Fjern</button>` : ''}`);
  const inp = $('#amt');
  inp.focus(); inp.select();
  const upd = () => { const g = num(inp.value); $('#amt-k').textContent = r0(f.kcal * g / 100) + ' kcal'; $('#amt-p').textContent = fmt(f.protein * g / 100) + ' g'; };
  inp.addEventListener('input', upd); upd();
  $('#sheet').querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => { inp.value = c.dataset.g; upd(); }));
  $('#amt-save').addEventListener('click', () => { const g = num(inp.value); if (g > 0) { onSave(g); } });
  if (onDelete) $('#amt-del').addEventListener('click', onDelete);
}

// Mengden som sist ble ført for denne matvaren (brukes som forslag neste gang)
function lastGrams(foodId) {
  for (const k of Object.keys(S.log).sort().reverse()) {
    const day = S.log[k];
    for (const m of [...MEALS].reverse()) { const list = day[m.key] || []; for (let i = list.length - 1; i >= 0; i--) if (list[i].foodId === foodId) return list[i].grams; }
  }
  return null;
}
function pickFood(id) {
  const f = food(id); const mealKey = UI.addMeal;
  amountSheet({ f, grams: lastGrams(f.id) || f.portion || 100, onSave: g => {
    dayLog(UI.date)[mealKey].push({ id: uid(), foodId: f.id, name: f.name, grams: g, kcal: f.kcal, protein: f.protein, carbs: f.carbs || 0, fat: f.fat || 0 });
    f.used = (f.used || 0) + 1; save(); closeSheet(); render();
  } });
}

function addMealItems(id) {
  const m = S.meals.find(x => x.id === id);
  const list = dayLog(UI.date)[UI.addMeal];
  for (const it of m.items) { const f = food(it.foodId); if (f) list.push({ id: uid(), foodId: f.id, name: f.name, grams: it.grams, kcal: f.kcal, protein: f.protein, carbs: f.carbs || 0, fat: f.fat || 0 }); }
  save(); closeSheet(); render(); toast(`«${m.name}» lagt til`);
}

function quickSheet(mealKey, existing) {
  const label = MEALS.find(m => m.key === mealKey).label;
  openSheet(`<h3>⚡ Hurtigtillegg – ${label}<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
    <label>Kalorier (kcal)</label><input id="q-kcal" type="text" inputmode="numeric" autocomplete="off" value="${existing ? r0(existing.kcal) : ''}" placeholder="F.eks. 600">
    <div class="chips">${[100, 200, 300, 500, 800].map(k => `<button class="chip" data-k="${k}">${k}</button>`).join('')}</div>
    <label>Protein (g, valgfritt)</label><input id="q-prot" type="text" inputmode="decimal" autocomplete="off" value="${existing && existing.protein ? fmt(existing.protein) : ''}">
    <label>Beskrivelse (valgfritt)</label><input id="q-name" value="${existing ? esc(existing.name) : ''}" placeholder="F.eks. Pizza hos venner">
    <button class="btn primary wide" id="q-save">Lagre</button>
    ${existing ? '<button class="btn danger wide" id="q-del">Fjern</button>' : ''}`);
  $('#sheet').querySelectorAll('[data-k]').forEach(c => c.addEventListener('click', () => { $('#q-kcal').value = c.dataset.k; }));
  setTimeout(() => $('#q-kcal').focus(), 50);
  $('#q-save').addEventListener('click', () => {
    const kcal = num($('#q-kcal').value); if (!(kcal > 0)) { $('#q-kcal').focus(); return; }
    const data = { name: $('#q-name').value.trim() || 'Hurtigtillegg', grams: 100, kcal, protein: num($('#q-prot').value), carbs: 0, fat: 0, quick: true, foodId: null };
    if (existing) Object.assign(existing, data); else dayLog(UI.date)[mealKey].push({ id: uid(), ...data });
    save(); closeSheet(); render();
  });
  if (existing) $('#q-del').addEventListener('click', () => { const list = dayLog(UI.date)[mealKey]; list.splice(list.indexOf(existing), 1); save(); closeSheet(); render(); });
}

function editEntry(mealKey, id) {
  const list = dayLog(UI.date)[mealKey];
  const e = list.find(x => x.id === id);
  if (e.quick) return quickSheet(mealKey, e);
  amountSheet({ f: e, title: e.name, grams: e.grams,
    onSave: g => { e.grams = g; save(); closeSheet(); render(); },
    onDelete: () => { list.splice(list.indexOf(e), 1); save(); closeSheet(); render(); } });
}

function saveAsMeal(mealKey) {
  const list = dayLog(UI.date)[mealKey];
  const label = MEALS.find(m => m.key === mealKey).label;
  openSheet(`<h3>Lagre som måltid<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
    <small class="muted">${list.map(e => esc(e.name)).join(', ')}</small>
    <label>Navn på måltidet</label><input id="meal-name" value="${esc(label + ' ' + niceDate(UI.date).toLowerCase())}">
    <button class="btn primary wide" id="meal-save">Lagre</button>`);
  $('#meal-save').addEventListener('click', () => {
    const name = $('#meal-name').value.trim(); if (!name) return;
    const items = list.filter(e => food(e.foodId)).map(e => ({ foodId: e.foodId, grams: e.grams }));
    S.meals.push({ id: uid(), name, items }); save(); closeSheet(); toast('Måltid lagret');
  });
}

// ---------- Matvarer ----------
function renderFoods() {
  $('#topbar').innerHTML = `<h1>Matvarer</h1><button class="btn primary small" data-action="scan-new">📷 Scan</button>`;
  const foods = [...S.foods].sort((a, b) => a.name.localeCompare(b.name, 'no'));
  $('#view').innerHTML = `
    <div class="card"><h2>Måltider <button class="btn small" data-action="new-meal">+ Nytt</button></h2>
      ${S.meals.length ? S.meals.map(m => { const t = mealTotals(m); return `<div class="row list-item" data-action="edit-meal" data-id="${m.id}"><div class="grow"><div class="name">🍱 ${esc(m.name)}</div>
        <small class="muted">${m.items.map(it => esc(food(it.foodId)?.name || '?')).join(', ')}</small></div>
        <div class="num">${r0(t.kcal)} kcal<br><small class="muted">${fmt(t.protein)} g prot</small></div></div>`; }).join('')
        : `<div class="empty">Ingen måltider ennå. Sett sammen et her, eller trykk «Lagre som måltid» i dagboka.</div>`}</div>
    <div class="card"><h2>Matvarer <button class="btn small" data-action="new-food">+ Ny</button></h2>
      ${foods.length ? foods.map(f => `<div class="row list-item" data-action="edit-food" data-id="${f.id}"><div class="grow"><div class="name">${esc(f.name)}</div>
        <small class="muted">per 100 g${f.portion ? ' · porsjon ' + fmt(f.portion) + ' g' : ''}</small></div>
        <div class="num">${r0(f.kcal)} kcal<br><small class="muted">${fmt(f.protein)} g prot</small></div></div>`).join('')
        : `<div class="empty">Ingen matvarer ennå.</div>`}</div>`;
}

function foodForm(existing, prefill, afterSave) {
  const f = existing || Object.assign({ name: '', kcal: '', protein: '', carbs: '', fat: '', portion: '' }, prefill || {});
  const v = x => (x === '' || x == null) ? '' : x;
  openSheet(`<h3>${existing ? 'Rediger matvare' : 'Ny matvare'}<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
    ${existing ? '' : `<button class="btn blue wide" id="ff-scan">📷 Scan næringsinnhold</button>`}
    <label>Navn</label><input id="ff-name" value="${esc(f.name)}" placeholder="F.eks. Kyllingfilet">
    <div class="section-title">Per 100 g</div>
    <div class="grid2">
      <div><label>Kalorier (kcal)</label><input id="ff-kcal" type="text" inputmode="decimal" autocomplete="off" value="${v(f.kcal)}"></div>
      <div><label>Protein (g)</label><input id="ff-protein" type="text" inputmode="decimal" autocomplete="off" value="${v(f.protein)}"></div>
      <div><label>Karbohydrater (g)</label><input id="ff-carbs" type="text" inputmode="decimal" autocomplete="off" value="${v(f.carbs)}"></div>
      <div><label>Fett (g)</label><input id="ff-fat" type="text" inputmode="decimal" autocomplete="off" value="${v(f.fat)}"></div>
    </div>
    <label>Porsjonsstørrelse i gram (valgfritt)</label><input id="ff-portion" type="text" inputmode="decimal" autocomplete="off" value="${v(f.portion)}">
    <button class="btn primary wide" id="ff-save">Lagre</button>
    ${existing ? `<button class="btn danger wide" id="ff-del">Slett matvare</button>` : ''}`);
  if (!existing) $('#ff-scan').addEventListener('click', () => {
    const name = $('#ff-name').value;
    openScanner(vals => foodForm(null, Object.assign({ name }, vals), afterSave));
  });
  $('#ff-save').addEventListener('click', () => {
    const name = $('#ff-name').value.trim();
    if (!name) { $('#ff-name').focus(); return; }
    const data = { name, kcal: num($('#ff-kcal').value), protein: num($('#ff-protein').value), carbs: num($('#ff-carbs').value), fat: num($('#ff-fat').value), portion: num($('#ff-portion').value) };
    let target = existing;
    if (existing) Object.assign(existing, data); else { target = Object.assign({ id: uid() }, data); S.foods.push(target); }
    save(); closeSheet();
    if (afterSave) afterSave(target); else render();
  });
  if (existing) $('#ff-del').addEventListener('click', () => {
    if (!confirm(`Slette «${existing.name}»?`)) return;
    S.foods = S.foods.filter(x => x !== existing);
    S.meals.forEach(m => m.items = m.items.filter(it => it.foodId !== existing.id));
    save(); closeSheet(); render();
  });
}

function mealForm(existing) {
  const draft = existing ? { name: existing.name, items: existing.items.map(i => ({ ...i })) } : { name: '', items: [] };
  const draw = () => {
    const opts = [...S.foods].sort((a, b) => a.name.localeCompare(b.name, 'no')).map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('');
    openSheet(`<h3>${existing ? 'Rediger måltid' : 'Nytt måltid'}<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
      <label>Navn</label><input id="mf-name" value="${esc(draft.name)}" placeholder="F.eks. Havregrøt med bær">
      <div class="section-title">Innhold</div>
      ${draft.items.length ? draft.items.map((it, i) => `<div class="row"><div class="grow name">${esc(food(it.foodId)?.name || '?')}</div>
        <input data-i="${i}" class="mf-g" type="text" inputmode="decimal" autocomplete="off" value="${it.grams}" style="width:80px"> g
        <button class="btn danger small" data-rm="${i}">✕</button></div>`).join('') : '<div class="empty">Ingen matvarer lagt til</div>'}
      ${S.foods.length ? `<div class="grid2" style="align-items:end"><div><label>Matvare</label><select id="mf-food">${opts}</select></div>
        <div><label>Gram</label><input id="mf-grams" type="text" inputmode="decimal" autocomplete="off" value="100"></div></div>
        <button class="btn wide" id="mf-add">+ Legg til matvare</button>` : '<div class="empty">Legg inn matvarer først.</div>'}
      <button class="btn primary wide" id="mf-save">Lagre måltid</button>
      ${existing ? `<button class="btn danger wide" id="mf-del">Slett måltid</button>` : ''}`);
    const sync = () => { draft.name = $('#mf-name').value; document.querySelectorAll('.mf-g').forEach(x => draft.items[x.dataset.i].grams = num(x.value)); };
    $('#sheet').querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => { sync(); draft.items.splice(+b.dataset.rm, 1); draw(); }));
    if ($('#mf-add')) $('#mf-add').addEventListener('click', () => { sync(); draft.items.push({ foodId: $('#mf-food').value, grams: num($('#mf-grams').value) || 100 }); draw(); });
    $('#mf-save').addEventListener('click', () => {
      sync(); if (!draft.name.trim()) { $('#mf-name').focus(); return; }
      if (existing) Object.assign(existing, draft); else S.meals.push({ id: uid(), ...draft });
      save(); closeSheet(); render();
    });
    if (existing) $('#mf-del').addEventListener('click', () => { if (confirm('Slette måltidet?')) { S.meals = S.meals.filter(m => m !== existing); save(); closeSheet(); render(); } });
  };
  draw();
}

// ---------- Trening ----------
function lastPerformance(name, excludeId) {
  const n = name.trim().toLowerCase();
  for (let i = S.workouts.length - 1; i >= 0; i--) {
    const w = S.workouts[i]; if (w.id === excludeId) continue;
    const ex = w.exercises.find(e => e.name.trim().toLowerCase() === n);
    if (ex) { const sets = ex.sets.filter(s => s.done); if (sets.length) return { date: w.date, sets }; }
  }
  return null;
}

function renderTraining() {
  if (S.active) return renderActiveWorkout();
  $('#topbar').innerHTML = `<h1>Trening</h1><button class="btn small" data-action="new-template">+ Ny mal</button>`;
  const hist = [...S.workouts].reverse().slice(0, 30);
  $('#view').innerHTML = `
    <div class="card"><h2>Treningsmaler</h2>
      ${S.templates.map(t => `<div class="row"><div class="grow list-item" data-action="edit-template" data-id="${t.id}"><div class="name"><b>${esc(t.name)}</b></div>
        <small class="muted">${t.exercises.map(e => esc(e.name)).join(' · ')}</small></div>
        <button class="btn primary small" data-action="start-workout" data-id="${t.id}">Start</button></div>`).join('') || '<div class="empty">Ingen maler ennå.</div>'}
      <button class="btn wide" data-action="start-workout" data-id="">Start tom økt</button></div>
    <div class="card"><h2>Historikk</h2>
      ${hist.length ? hist.map(w => { const vol = w.exercises.reduce((a, e) => a + e.sets.filter(s => s.done).reduce((b, s) => b + s.w * s.r, 0), 0);
        const dur = w.end && w.start ? Math.round((w.end - w.start) / 60000) : 0;
        return `<div class="row list-item" data-action="view-workout" data-id="${w.id}"><div class="grow"><div class="name">${esc(w.name)}</div>
          <small class="muted">${esc(niceDate(w.date))}${dur ? ' · ' + dur + ' min' : ''}</small></div>
          <div class="num">${r0(vol).toLocaleString('no-NO')} kg<br><small class="muted">volum</small></div></div>`; }).join('')
        : '<div class="empty">Ingen fullførte økter ennå.</div>'}</div>`;
}

function templateForm(existing) {
  const draft = existing ? JSON.parse(JSON.stringify(existing)) : { name: '', exercises: [{ name: '', sets: 3, reps: 8, rest: 120 }] };
  const draw = () => {
    openSheet(`<h3>${existing ? 'Rediger mal' : 'Ny treningsmal'}<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
      <label>Navn på økta</label><input id="tf-name" value="${esc(draft.name)}" placeholder="F.eks. Styrke dag 2">
      <div class="section-title">Øvelser</div>
      <div class="grid4"><small class="muted">Øvelse</small><small class="muted">Sett</small><small class="muted">Reps</small><small class="muted">Pause (s)</small><span></span></div>
      ${draft.exercises.map((e, i) => `<div class="grid4" style="margin-top:6px" data-i="${i}">
        <input class="tf-n" value="${esc(e.name)}" placeholder="Øvelse">
        <input class="tf-s" type="number" inputmode="numeric" value="${e.sets}">
        <input class="tf-r" type="number" inputmode="numeric" value="${e.reps}">
        <input class="tf-p" type="number" inputmode="numeric" value="${e.rest}">
        <button class="btn danger small" data-rm="${i}">✕</button></div>`).join('')}
      <button class="btn wide" id="tf-add">+ Legg til øvelse</button>
      <button class="btn primary wide" id="tf-save">Lagre mal</button>
      ${existing ? `<button class="btn danger wide" id="tf-del">Slett mal</button>` : ''}`);
    const sync = () => {
      draft.name = $('#tf-name').value;
      document.querySelectorAll('#sheet .grid4[data-i]').forEach(row => {
        const e = draft.exercises[row.dataset.i];
        e.name = $('.tf-n', row).value; e.sets = Math.max(1, r0(num($('.tf-s', row).value))); e.reps = r0(num($('.tf-r', row).value)); e.rest = r0(num($('.tf-p', row).value));
      });
    };
    $('#sheet').querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => { sync(); draft.exercises.splice(+b.dataset.rm, 1); draw(); }));
    $('#tf-add').addEventListener('click', () => { sync(); const last = draft.exercises[draft.exercises.length - 1]; draft.exercises.push({ name: '', sets: last?.sets || 3, reps: last?.reps || 8, rest: last?.rest || 120 }); draw(); });
    $('#tf-save').addEventListener('click', () => {
      sync(); draft.exercises = draft.exercises.filter(e => e.name.trim());
      if (!draft.name.trim()) { $('#tf-name').focus(); return; }
      if (existing) Object.assign(existing, draft); else S.templates.push({ id: uid(), ...draft });
      save(); closeSheet(); render();
    });
    if (existing) $('#tf-del').addEventListener('click', () => { if (confirm('Slette malen?')) { S.templates = S.templates.filter(t => t !== existing); save(); closeSheet(); render(); } });
  };
  draw();
}

function makeExercise(name, sets, reps, rest) {
  const prev = lastPerformance(name);
  return { name, rest, targetReps: reps, sets: Array.from({ length: sets }, (_, i) => {
    const p = prev && (prev.sets[i] || prev.sets[prev.sets.length - 1]);
    return { w: p ? p.w : '', r: reps || (p ? p.r : ''), done: false };
  }) };
}

function startWorkout(templateId) {
  const t = S.templates.find(x => x.id === templateId);
  S.active = { id: uid(), templateId: t?.id || null, name: t ? t.name : 'Fri økt', date: dateKey(new Date()), start: Date.now(),
    exercises: t ? t.exercises.map(e => makeExercise(e.name, e.sets, e.reps, e.rest)) : [] };
  save(); render();
}

function renderActiveWorkout() {
  const w = S.active;
  const mins = Math.floor((Date.now() - w.start) / 60000);
  $('#topbar').innerHTML = `<h1>${esc(w.name)}</h1><small class="muted">${mins} min</small>`;
  $('#view').innerHTML = w.exercises.map((e, ei) => {
    const prev = lastPerformance(e.name, w.id);
    return `<div class="card"><h2>${esc(e.name)} <small>Pause ${mmss(e.rest)}</small></h2>
      ${prev ? `<div class="prev">Forrige (${esc(niceDate(prev.date))}): ${prev.sets.map(s => `${fmt(s.w)}×${s.r}`).join(', ')}</div>` : ''}
      <div class="setrow"><small class="muted idx">Sett</small><small class="muted" style="text-align:center">kg</small><small class="muted" style="text-align:center">Reps</small><span></span></div>
      ${e.sets.map((s, si) => `<div class="setrow ${s.done ? 'done' : ''}"><div class="idx">${si + 1}</div>
        <input type="text" inputmode="decimal" autocomplete="off" value="${s.w}" data-set="${ei}:${si}:w">
        <input type="number" inputmode="numeric" value="${s.r}" data-set="${ei}:${si}:r">
        <button class="check ${s.done ? 'done' : ''}" data-action="toggle-set" data-ei="${ei}" data-si="${si}">✓</button></div>`).join('')}
      <div class="btnrow"><button class="btn small" data-action="add-set" data-ei="${ei}">+ Sett</button>
        <button class="btn small" data-action="ex-rest" data-ei="${ei}">⏱ Endre pause</button>
        <button class="btn small danger" data-action="rm-ex" data-ei="${ei}">Fjern</button></div></div>`;
  }).join('') + `
    <button class="btn wide" data-action="add-ex">+ Legg til øvelse</button>
    <button class="btn primary wide" data-action="finish-workout">Fullfør økt</button>
    <button class="btn danger wide" data-action="cancel-workout">Avbryt økt</button>`;
  document.querySelectorAll('[data-set]').forEach(inp => inp.addEventListener('input', () => {
    const [ei, si, k] = inp.dataset.set.split(':'); const sets = S.active.exercises[ei].sets; sets[si][k] = num(inp.value);
    // Fyll inn samme verdi i senere sett som ikke er påbegynt
    for (let j = +si + 1; j < sets.length; j++) if (!sets[j].done && sets[j][k] === '') { sets[j][k] = sets[si][k]; const o = document.querySelector(`[data-set="${ei}:${j}:${k}"]`); if (o) o.value = sets[si][k]; }
    save();
  }));
}

function toggleSet(ei, si) {
  const e = S.active.exercises[ei]; const s = e.sets[si];
  s.done = !s.done;
  if (s.done) { if (s.w === '') s.w = 0; if (s.r === '') s.r = 0; if (e.rest > 0) startRest(e.rest, e.name); }
  save(); render();
}

// ---------- Pausetimer ----------
let audioCtx;
function unlockAudio() { try { if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); } catch (e) {} }
function beep() {
  try {
    unlockAudio();
    [0, 0.25, 0.5].forEach(t => { const o = audioCtx.createOscillator(); const g = audioCtx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
      g.gain.setValueAtTime(0.3, audioCtx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + t + 0.2); o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.2); });
  } catch (e) {}
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
function startRest(sec, name) { S.rest = { end: Date.now() + sec * 1000, total: sec, name, beeped: false }; save(); renderRest(); }
function renderRest() {
  const bar = $('#restbar');
  if (!S.rest) { bar.classList.add('hidden'); return; }
  const left = (S.rest.end - Date.now()) / 1000;
  bar.classList.remove('hidden');
  bar.classList.toggle('finished', left <= 0);
  bar.innerHTML = `<div class="t">${left > 0 ? mmss(left) : 'Klar! 💪'}</div>
    <small>${esc(S.rest.name)}</small>
    ${left > 0 ? `<button data-action="rest-adj" data-s="-15">−15</button><button data-action="rest-adj" data-s="15">+15</button>` : ''}
    <button data-action="rest-stop">${left > 0 ? 'Hopp over' : 'OK'}</button>`;
}
setInterval(() => {
  if (!S.rest) return;
  const left = (S.rest.end - Date.now()) / 1000;
  if (left <= 0 && !S.rest.beeped) { S.rest.beeped = true; save(); beep(); }
  if (left < -30) { S.rest = null; save(); }
  renderRest();
}, 500);

// ---------- Aktiviteter (forbrente kalorier) ----------
function activitySheet(existing) {
  const acts = activitiesSorted();
  const kg = bodyWeight();
  const sel = existing ? (acts.find(a => a.name === existing.name) || acts[0]) : acts[0];
  openSheet(`<h3>${existing ? 'Rediger aktivitet' : 'Legg til aktivitet'}<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
    <label>Aktivitet</label>
    <div class="chips" id="act-chips">${acts.map(a => `<button class="chip ${a.id === sel.id ? 'active' : ''}" data-id="${a.id}">${esc(a.name)}</button>`).join('')}
      <button class="chip" id="act-new">+ Ny aktivitet</button></div>
    <label>Varighet (minutter)</label><input id="act-min" type="text" inputmode="numeric" autocomplete="off" value="${existing ? existing.minutes : 30}">
    <div class="chips">${[15, 30, 45, 60, 90].map(m => `<button class="chip" data-m="${m}">${m} min</button>`).join('')}</div>
    <label>Forbrente kalorier (kan endres, f.eks. fra pulsklokka)</label><input id="act-kcal" type="text" inputmode="numeric" autocomplete="off">
    <small class="muted" id="act-info"></small>
    <button class="btn primary wide" id="act-save">Lagre</button>
    ${existing ? '<button class="btn danger wide" id="act-del">Fjern</button>' : ''}`);
  let cur = sel, manual = !!existing;
  const kcalInp = $('#act-kcal'), minInp = $('#act-min');
  const calc = () => r0(cur.met * kg * num(minInp.value) / 60);
  const upd = () => { if (!manual) kcalInp.value = calc(); $('#act-info').textContent = `Beregnet: ${calc()} kcal (${esc(cur.name)}, ${fmt(kg)} kg kroppsvekt${S.weights.length ? '' : ' – legg inn vekt under «Vekt» for riktigere tall'})`; };
  if (existing) kcalInp.value = r0(existing.kcal);
  upd();
  $('#act-chips').querySelectorAll('[data-id]').forEach(c => c.addEventListener('click', () => {
    cur = acts.find(a => a.id === c.dataset.id); manual = false;
    $('#act-chips').querySelectorAll('.chip').forEach(x => x.classList.toggle('active', x === c)); upd(); }));
  $('#sheet').querySelectorAll('[data-m]').forEach(c => c.addEventListener('click', () => { minInp.value = c.dataset.m; manual = false; upd(); }));
  minInp.addEventListener('input', () => { manual = false; upd(); });
  kcalInp.addEventListener('input', () => { manual = true; });
  $('#act-new').addEventListener('click', () => newActivitySheet(() => activitySheet(existing)));
  $('#act-save').addEventListener('click', () => {
    const minutes = r0(num(minInp.value)), kcal = num(kcalInp.value);
    if (!(minutes > 0) || !(kcal >= 0)) { minInp.focus(); return; }
    const list = dayLog(UI.date).trening;
    if (existing) Object.assign(existing, { name: cur.name, minutes, kcal });
    else list.push({ id: uid(), name: cur.name, minutes, kcal });
    save(); closeSheet(); render();
  });
  if (existing) $('#act-del').addEventListener('click', () => { const list = dayLog(UI.date).trening; list.splice(list.indexOf(existing), 1); save(); closeSheet(); render(); });
}
function newActivitySheet(back) {
  openSheet(`<h3>Ny aktivitet<button class="btn ghost" id="na-back">Tilbake</button></h3>
    <label>Navn</label><input id="na-name" placeholder="F.eks. Svømming">
    <label>Intensitet</label><select id="na-met">
      <option value="3">Lett (rolig gåtur, yoga) – MET 3</option><option value="5">Moderat (rask gange, lett sykling) – MET 5</option>
      <option value="7" selected>Hard (jogging, svømming) – MET 7</option><option value="10">Svært hard (intervaller, rask løping) – MET 10</option></select>
    <button class="btn primary wide" id="na-save">Lagre aktivitet</button>`);
  $('#na-back').addEventListener('click', back);
  $('#na-save').addEventListener('click', () => { const name = $('#na-name').value.trim(); if (!name) return;
    S.activities.push({ id: uid(), name, met: num($('#na-met').value) }); save(); back(); });
}

// ---------- Claude (føre mat og trening med vanlig tekst) ----------
const CLAUDE_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (smartest)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (raskere, billigere)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (raskest, billigst)' },
];
const CLAUDE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['reply', 'items', 'activities'],
  properties: {
    reply: { type: 'string', description: 'Kort svar til brukeren på norsk' },
    items: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['meal', 'name', 'grams', 'kcal', 'protein', 'carbs', 'fat', 'food_id'],
      properties: {
        meal: { type: 'string', enum: ['frokost', 'lunsj', 'middag', 'snacks'] },
        name: { type: 'string' },
        grams: { type: ['number', 'null'], description: 'Mengde i gram, null hvis ukjent' },
        kcal: { type: 'number', description: 'Totale kalorier for mengden' },
        protein: { type: 'number', description: 'Totalt protein i gram' },
        carbs: { type: 'number' }, fat: { type: 'number' },
        food_id: { type: ['string', 'null'], description: 'id fra brukerens lagrede matvarer hvis den passer, ellers null' },
      } } },
    activities: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'minutes', 'kcal'],
      properties: { name: { type: 'string' }, minutes: { type: 'number' }, kcal: { type: 'number' } } } },
  },
};
let claudeChat = null; // {date, messages:[], pending:{items, activities}}
let AnthropicLib = null;

function claudeSystemPrompt() {
  const foods = S.foods.map(f => `${f.id} | ${f.name} | per 100 g: ${r0(f.kcal)} kcal, ${f.protein} g protein, ${f.carbs || 0} g karbo, ${f.fat || 0} g fett${f.portion ? ' | porsjon ' + f.portion + ' g' : ''}`).join('\n') || '(ingen)';
  const acts = activitiesSorted().map(a => `${a.name} (MET ${a.met})`).join(', ');
  return `Du hjelper brukeren å føre mat og trening i en norsk kalori- og treningsdagbok. Brukeren beskriver med vanlig tekst hva de har spist eller trent.

Gjør om beskrivelsen til matvarer (items) med realistiske anslag for kalorier, protein, karbohydrater og fett for mengden som er spist, basert på vanlige norske produkter og porsjonsstørrelser. Bruk brukerens lagrede matvarer når de passer (sett food_id og regn ut fra verdiene per 100 g). Del opp sammensatte måltider i hovedingrediensene når det gir bedre anslag. Velg måltid ut fra det brukeren sier; hvis ikke sagt, bruk klokkeslettet: før 10.30 frokost, 10.30–15 lunsj, 15–20 middag, ellers snacks.

Hvis brukeren beskriver trening, legg den i activities med forbrente kalorier (MET × kroppsvekt × timer). Kroppsvekt: ${fmt(bodyWeight())} kg. Kjente aktiviteter: ${acts}.

reply skal være én eller to korte setninger på norsk som oppsummerer hva du har ført, og nevner antagelser om mengder. Hvis brukeren bare stiller et spørsmål eller ber om endringer, svar i reply og returner den oppdaterte, komplette listen over det som skal føres (tom liste hvis ingenting skal føres). Ikke still oppfølgingsspørsmål når et rimelig anslag holder.

Brukerens lagrede matvarer (id | navn | verdier):
${foods}`;
}

function openClaude() {
  if (!claudeChat || claudeChat.date !== UI.date) claudeChat = { date: UI.date, messages: [], log: [], pending: null };
  drawClaude();
}
function pendingHtml(c) {
  const pend = c.pending;
  return pend && (pend.items.length || pend.activities.length) ? `<div class="card" style="background:var(--card2)">
      ${pend.items.map(it => `<div class="row"><div class="grow"><div class="name">${esc(it.name)}</div>
        <small class="muted">${esc(MEALS.find(m => m.key === it.meal)?.label || it.meal)}${it.grams ? ' · ' + fmt(it.grams) + ' g' : ''}</small></div>
        <div class="num">${r0(it.kcal)} kcal<br><small class="muted">${fmt(it.protein)} g prot</small></div></div>`).join('')}
      ${pend.activities.map(a => `<div class="row"><div class="grow"><div class="name">🏃 ${esc(a.name)}</div><small class="muted">${r0(a.minutes)} min</small></div>
        <div class="num" style="color:var(--accent)">−${r0(a.kcal)} kcal</div></div>`).join('')}
      <button class="btn primary wide" data-action="claude-apply">Legg til i dagboka (${esc(niceDate(c.date).toLowerCase())})</button></div>` : '';
}

// Gratis variant: åpner Claude-appen med ferdig tekst, og leser svaret fra utklippstavla.
function claudeAppPrompt(userText) {
  const foods = [...S.foods].sort((a, b) => (b.used || 0) - (a.used || 0)).slice(0, 30)
    .map(f => `${f.id}|${f.name}|${r0(f.kcal)} kcal, ${f.protein} g prot, ${f.carbs || 0} g karbo, ${f.fat || 0} g fett per 100 g`).join('\n');
  const now = new Date();
  return `Hjelp meg å føre mat og trening i kaloriappen min «Kost & Løft». Lag realistiske anslag (norske produkter og porsjoner). Klokka er ${now.toTimeString().slice(0, 5)}. Velg måltid ut fra det jeg sier, ellers klokka (før 10.30 frokost, til 15 lunsj, til 20 middag, ellers snacks). Kroppsvekt for treningskalorier: ${fmt(bodyWeight())} kg.

Svar med én kort setning med oppsummering, og deretter ÉN kodeblokk med JSON i nøyaktig dette formatet:
{"kostloft":1,"items":[{"meal":"frokost|lunsj|middag|snacks","name":"…","grams":tall eller null,"kcal":totalt,"protein":g,"carbs":g,"fat":g,"food_id":id eller null}],"activities":[{"name":"…","minutes":tall,"kcal":tall}]}
kcal/protein/carbs/fat er totalen for mengden som er spist. Bruk food_id når en av mine lagrede matvarer passer.${foods ? `

Mine lagrede matvarer (id|navn|verdier):
${foods}` : ''}

Dette har jeg spist/trent: ${userText || ''}`;
}
function parseClaudePaste(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('Fant ingen data fra Claude i teksten.');
  const data = JSON.parse(text.slice(a, b + 1));
  const valid = MEALS.map(m => m.key);
  const n = v => (typeof v === 'number' && isFinite(v) ? v : num(v));
  return {
    items: (data.items || []).filter(it => it && valid.includes(it.meal) && it.name).map(it => ({
      meal: it.meal, name: String(it.name).slice(0, 80), grams: it.grams ? n(it.grams) : null,
      kcal: n(it.kcal), protein: n(it.protein), carbs: n(it.carbs), fat: n(it.fat), food_id: it.food_id || null })),
    activities: (data.activities || []).filter(x => x && x.name && n(x.minutes) > 0).map(x => ({ name: String(x.name).slice(0, 60), minutes: n(x.minutes), kcal: n(x.kcal) })),
  };
}
function drawClaudeFree() {
  const c = claudeChat;
  openSheet(`<h3>✨ Før med Claude<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
    <p class="muted" style="font-size:14px;margin:0">1. Skriv hva du har spist eller trent (eller vent og si det til Claude).<br>2. Trykk «Åpne Claude» og send meldingen.<br>3. Kopier svaret fra Claude, kom tilbake og trykk «Lim inn fra Claude».</p>
    <textarea id="cf-in" rows="3" placeholder="F.eks. to egg og to skiver grovbrød med ost til frokost, og 45 min sykling"></textarea>
    <button class="btn blue wide" id="cf-open">Åpne Claude</button>
    <button class="btn primary wide" id="cf-paste">📋 Lim inn fra Claude</button>
    <div id="cf-manual" class="hidden"><textarea id="cf-text" rows="4" placeholder="Lim inn svaret fra Claude her"></textarea>
      <button class="btn wide" id="cf-read">Les inn</button></div>
    <div id="cf-msg" class="muted" style="font-size:14px;margin-top:8px">${esc(c.note || '')}</div>
    ${pendingHtml(c)}
    <p class="muted" style="font-size:12px;margin-top:14px">Har du en API-nøkkel fra Anthropic, kan du legge den inn under Innstillinger for å chatte direkte i appen.</p>`);
  const show = txt => {
    try { c.pending = parseClaudePaste(txt); const n = c.pending.items.length + c.pending.activities.length;
      c.note = n ? `Fant ${n} ting. Sjekk og trykk «Legg til».` : 'Svaret inneholdt ingenting å føre.'; drawClaudeFree(); }
    catch (e) { $('#cf-msg').textContent = 'Kunne ikke lese svaret. Sørg for å kopiere hele svaret fra Claude (eller bare kodeblokken).'; $('#cf-manual').classList.remove('hidden'); }
  };
  $('#cf-open').addEventListener('click', () => {
    const prompt = claudeAppPrompt($('#cf-in').value.trim());
    // Kopierer også teksten, i tilfelle Claude-appen ikke fyller den inn automatisk.
    if (navigator.clipboard) navigator.clipboard.writeText(prompt).catch(() => {});
    window.open('https://claude.ai/new?q=' + encodeURIComponent(prompt), '_blank');
  });
  $('#cf-paste').addEventListener('click', async () => {
    try { const txt = await navigator.clipboard.readText(); if (!txt) throw 0; show(txt); }
    catch (e) { $('#cf-manual').classList.remove('hidden'); $('#cf-msg').textContent = 'Lim inn svaret i feltet under.'; $('#cf-text').focus(); }
  });
  $('#cf-read').addEventListener('click', () => show($('#cf-text').value));
}

function drawClaude(busy) {
  const c = claudeChat;
  if (!S.settings.apiKey) return drawClaudeFree();
  const pendHtml = pendingHtml(c);
  openSheet(`<h3>✨ Spør Claude<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
    <div id="claude-log">${c.log.map(m => `<div class="bubble ${m.role}">${esc(m.text)}</div>`).join('') ||
      '<p class="muted" style="font-size:14px">Skriv hva du har spist eller trent, f.eks. «to egg, to skiver grovbrød med ost og en kaffe latte til frokost» eller «løp 5 km på 28 min». Du kan bruke mikrofonen på tastaturet.</p>'}
      ${busy ? '<div class="bubble assistant">Tenker…</div>' : ''}</div>
    ${pendHtml}
    <textarea id="claude-in" rows="3" placeholder="Hva har du spist eller trent?" ${busy ? 'disabled' : ''}></textarea>
    <button class="btn blue wide" id="claude-send" ${busy ? 'disabled' : ''}>Send</button>`);
  const inp = $('#claude-in');
  $('#claude-send').addEventListener('click', () => sendClaude(inp.value));
  if (!busy) setTimeout(() => inp.focus(), 50);
  const log = $('#sheet'); log.scrollTop = log.scrollHeight;
}

async function sendClaude(text) {
  text = text.trim(); if (!text) return;
  const c = claudeChat;
  const now = new Date();
  c.log.push({ role: 'user', text });
  c.messages.push({ role: 'user', content: `${text}\n\n(Dato som føres: ${c.date}. Klokka nå: ${now.toTimeString().slice(0, 5)}.)` });
  drawClaude(true);
  try {
    if (!AnthropicLib) AnthropicLib = (await import('./vendor/anthropic.mjs')).Anthropic;
    const client = new AnthropicLib({ apiKey: S.settings.apiKey, dangerouslyAllowBrowser: true });
    const model = S.settings.model || 'claude-opus-5-5';
    const params = {
      model, max_tokens: 8000,
      system: claudeSystemPrompt(),
      messages: c.messages,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: CLAUDE_SCHEMA } },
    };
    // Haiku har ikke server-side fallback ved avslag; Opus og Sonnet får det.
    const res = model.startsWith('claude-haiku')
      ? await client.messages.create(params)
      : await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    if (res.stop_reason === 'refusal') throw new Error('Claude ville ikke svare på dette. Prøv å formulere det annerledes.');
    if (res.stop_reason === 'max_tokens') throw new Error('Svaret ble for langt. Prøv å dele opp beskrivelsen.');
    const textBlock = res.content.find(b => b.type === 'text');
    const data = JSON.parse(textBlock.text);
    c.messages.push({ role: 'assistant', content: res.content });
    const valid = MEALS.map(m => m.key);
    c.pending = {
      items: (data.items || []).filter(it => valid.includes(it.meal) && it.kcal >= 0),
      activities: (data.activities || []).filter(a => a.kcal >= 0 && a.minutes > 0),
    };
    c.log.push({ role: 'assistant', text: data.reply || 'Ferdig.' });
  } catch (e) {
    c.messages.pop();
    let msg = e && e.message ? e.message : String(e);
    if (e && e.status === 401) msg = 'API-nøkkelen ble ikke godtatt. Sjekk den under Innstillinger.';
    else if (e && e.status === 429) msg = 'For mange forespørsler akkurat nå. Vent litt og prøv igjen.';
    else if (e && (e.status === 400 && /credit/i.test(msg))) msg = 'API-kontoen mangler kreditt. Fyll på på console.anthropic.com.';
    else if (e && e.name === 'APIConnectionError') msg = 'Fikk ikke kontakt med Claude. Sjekk nettforbindelsen.';
    c.log.push({ role: 'assistant', text: '⚠️ ' + msg });
  }
  drawClaude(false);
}

function applyClaude() {
  const c = claudeChat; const p = c.pending; if (!p) return;
  const day = dayLog(c.date);
  for (const it of p.items) {
    const f = it.food_id ? food(it.food_id) : null;
    if (f && it.grams) {
      day[it.meal].push({ id: uid(), foodId: f.id, name: f.name, grams: it.grams, kcal: f.kcal, protein: f.protein, carbs: f.carbs || 0, fat: f.fat || 0 });
    } else if (it.grams && it.grams > 0) {
      const k = 100 / it.grams;
      day[it.meal].push({ id: uid(), foodId: null, name: it.name, grams: it.grams, kcal: it.kcal * k, protein: it.protein * k, carbs: it.carbs * k, fat: it.fat * k, ai: true });
    } else {
      day[it.meal].push({ id: uid(), foodId: null, name: it.name, grams: 100, kcal: it.kcal, protein: it.protein, carbs: it.carbs, fat: it.fat, quick: true });
    }
  }
  for (const a of p.activities) day.trening.push({ id: uid(), name: a.name, minutes: r0(a.minutes), kcal: a.kcal });
  save(); closeSheet(); UI.date = c.date; setTab('dagbok');
  toast(`${p.items.length + p.activities.length} ting lagt til`);
  claudeChat = null;
}

// ---------- Kalender ----------
function openCalendar(monthKey) {
  const base = monthKey ? parseKey(monthKey) : parseKey(UI.date); base.setDate(1);
  UI.calMonth = dateKey(base);
  const y = base.getFullYear(), mo = base.getMonth();
  const days = new Date(y, mo + 1, 0).getDate();
  const startDow = (base.getDay() + 6) % 7; // mandag først
  const today = dateKey(new Date()); const goal = S.settings.kcalGoal;
  const workoutDays = new Set(S.workouts.map(w => w.date));
  const weightDays = new Set(S.weights.map(w => w.date));
  let cells = '';
  for (let i = 0; i < startDow; i++) cells += '<div></div>';
  let loggedDays = 0, kcalSum = 0, trainCount = 0;
  for (let d = 1; d <= days; d++) {
    const k = dateKey(new Date(y, mo, d)); const day = S.log[k];
    const kcal = day ? sumEntries(MEALS.flatMap(m => day[m.key] || [])).kcal - burned(day) : 0;
    if (kcal > 0) { loggedDays++; kcalSum += kcal; }
    if (workoutDays.has(k)) trainCount++;
    const cls = kcal <= 0 ? '' : (kcal > goal * 1.05 ? 'over' : kcal >= goal * 0.9 ? 'ok' : 'under');
    cells += `<button class="cal-day ${k === UI.date ? 'sel' : ''} ${k === today ? 'today' : ''}" data-action="cal-pick" data-k="${k}">
      <span class="dn">${d}</span><span class="kc ${cls}">${kcal > 0 ? r0(kcal) : ''}</span>
      <span class="ic2">${workoutDays.has(k) ? '🏋️' : ''}${weightDays.has(k) ? '⚖️' : ''}</span></button>`;
  }
  const title = base.toLocaleDateString('no-NO', { month: 'long', year: 'numeric' });
  const prev = dateKey(new Date(y, mo - 1, 1)), next = dateKey(new Date(y, mo + 1, 1));
  openSheet(`<h3>Kalender<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
    <div class="row" style="border:0"><button class="btn small" data-action="cal-month" data-k="${prev}">‹</button>
      <div class="grow" style="text-align:center;font-weight:700;text-transform:capitalize">${title}</div>
      <button class="btn small" data-action="cal-month" data-k="${next}">›</button></div>
    <div class="cal-grid">${['Ma', 'Ti', 'On', 'To', 'Fr', 'Lø', 'Sø'].map(x => `<div class="cal-h">${x}</div>`).join('')}${cells}</div>
    <div class="cal-legend"><span class="kc ok">●</span> nær målet <span class="kc under">●</span> under <span class="kc over">●</span> over · 🏋️ økt · ⚖️ innveiing</div>
    <div class="card" style="background:var(--card2)"><small class="muted">Denne måneden</small><br>
      ${loggedDays} dager ført · snitt ${loggedDays ? r0(kcalSum / loggedDays) : 0} kcal · ${trainCount} treningsøkter</div>`);
}

// ---------- Vekt ----------
function renderWeight() {
  $('#topbar').innerHTML = `<h1>Vekt</h1>`;
  const list = [...S.weights].sort((a, b) => a.date.localeCompare(b.date));
  const last = list[list.length - 1], first = list[0];
  const today = dateKey(new Date());
  const avg = days => { const from = new Date(); from.setDate(from.getDate() - days + 1); const fk = dateKey(from);
    const xs = list.filter(w => w.date >= fk && w.date <= today); return xs.length ? xs.reduce((a, w) => a + w.kg, 0) / xs.length : null; };
  const a7 = avg(7), a7prev = (() => { const t = new Date(); t.setDate(t.getDate() - 7); const f = new Date(); f.setDate(f.getDate() - 13);
    const xs = list.filter(w => w.date >= dateKey(f) && w.date <= dateKey(t)); return xs.length ? xs.reduce((a, w) => a + w.kg, 0) / xs.length : null; })();
  const sign = n => (n > 0 ? '+' : '') + fmt(n);
  $('#view').innerHTML = `
    <div class="card"><h2>Registrer innveiing</h2>
      <div class="grid2"><div><label>Dato</label><input id="w-date" type="date" value="${today}" max="${today}"></div>
      <div><label>Vekt (kg)</label><input id="w-kg" type="text" inputmode="decimal" autocomplete="off" step="0.1" placeholder="${last ? fmt(last.kg) : 'F.eks. 82,4'}"></div></div>
      <button class="btn primary wide" data-action="save-weight">Lagre</button></div>
    ${list.length ? `<div class="card"><div class="summary">
      <div class="stat"><small class="muted">Siste</small><b>${fmt(last.kg)} kg</b><small class="muted">${esc(niceDate(last.date))}</small></div>
      <div class="stat"><small class="muted">Siden start</small><b>${sign(last.kg - first.kg)} kg</b><small class="muted">fra ${fmt(first.kg)} kg</small></div>
      <div class="stat"><small class="muted">Snitt 7 dager</small><b>${a7 != null ? fmt(a7) + ' kg' : '–'}</b>
        <small class="muted">${a7 != null && a7prev != null ? sign(a7 - a7prev) + ' kg mot uka før' : ''}</small></div>
      <div class="stat"><small class="muted">Innveiinger</small><b>${list.length}</b></div></div>
      ${weightChart(list)}</div>
    <div class="card"><h2>Historikk</h2>${[...list].reverse().map(w => `<div class="row list-item" data-action="edit-weight" data-k="${w.date}">
      <div class="grow">${esc(parseKey(w.date).toLocaleDateString('no-NO', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}</div>
      <div class="num"><b>${fmt(w.kg)} kg</b></div></div>`).join('')}</div>`
    : '<div class="card"><div class="empty">Ingen innveiinger ennå. Legg inn den første over.</div></div>'}`;
}
function weightChart(list) {
  const pts = list.slice(-60); if (pts.length < 2) return '';
  const W = 340, H = 150, P = 28;
  const t0 = parseKey(pts[0].date).getTime(), t1 = parseKey(pts[pts.length - 1].date).getTime() || t0 + 1;
  const kgs = pts.map(p => p.kg); let lo = Math.min(...kgs), hi = Math.max(...kgs); if (hi - lo < 1) { lo -= .5; hi += .5; }
  const x = d => P + (parseKey(d).getTime() - t0) / Math.max(1, t1 - t0) * (W - P - 8);
  const yy = kg => 8 + (hi - kg) / (hi - lo) * (H - 26);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${yy(p.kg).toFixed(1)}`).join(' ');
  const lbl = d => parseKey(d).toLocaleDateString('no-NO', { day: 'numeric', month: 'short' });
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;margin-top:12px">
    <line x1="${P}" x2="${W - 8}" y1="${yy(hi)}" y2="${yy(hi)}" stroke="#2c313c"/><line x1="${P}" x2="${W - 8}" y1="${yy(lo)}" y2="${yy(lo)}" stroke="#2c313c"/>
    <text x="0" y="${yy(hi) + 4}" fill="#8b92a1" font-size="10">${fmt(hi)}</text><text x="0" y="${yy(lo) + 4}" fill="#8b92a1" font-size="10">${fmt(lo)}</text>
    <path d="${path}" fill="none" stroke="#60a5fa" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map(p => `<circle cx="${x(p.date).toFixed(1)}" cy="${yy(p.kg).toFixed(1)}" r="3" fill="#60a5fa"/>`).join('')}
    <text x="${P}" y="${H - 2}" fill="#8b92a1" font-size="10">${lbl(pts[0].date)}</text>
    <text x="${W - 8}" y="${H - 2}" fill="#8b92a1" font-size="10" text-anchor="end">${lbl(pts[pts.length - 1].date)}</text></svg>`;
}
function setWeight(k, kg) { S.weights = S.weights.filter(w => w.date !== k); if (kg > 0) S.weights.push({ date: k, kg: r1(kg) }); save(); }

// ---------- Innstillinger ----------
function renderSettings() {
  $('#topbar').innerHTML = `<h1>Innstillinger</h1>`;
  $('#view').innerHTML = `
    <div class="card"><h2>Daglige mål</h2>
      <div class="grid2"><div><label>Kalorier (kcal)</label><input id="g-kcal" type="number" inputmode="numeric" value="${S.settings.kcalGoal}"></div>
      <div><label>Protein (g)</label><input id="g-protein" type="number" inputmode="numeric" value="${S.settings.proteinGoal}"></div></div>
      <button class="btn primary wide" data-action="save-goals">Lagre mål</button></div>
    <div class="card"><h2>Claude</h2>
      <p class="muted" style="margin:0 0 6px;font-size:14px">✨ i dagboka bruker Claude-appen din gratis. Valgfritt: med en API-nøkkel (betalt per bruk) kan du chatte med Claude direkte i appen i stedet.
        Lag nøkkel på <a href="https://console.anthropic.com/settings/keys" target="_blank" style="color:var(--accent2)">console.anthropic.com</a>.
        Nøkkelen lagres bare på denne telefonen og sendes bare til Anthropic.</p>
      <label>API-nøkkel</label><input id="s-key" type="password" autocomplete="off" placeholder="sk-ant-…" value="${esc(S.settings.apiKey)}">
      <label>Modell</label><select id="s-model">${CLAUDE_MODELS.map(m => `<option value="${m.id}" ${m.id === S.settings.model ? 'selected' : ''}>${m.label}</option>`).join('')}</select>
      <button class="btn primary wide" data-action="save-claude">Lagre</button></div>
    <div class="card"><h2>Sikkerhetskopi</h2>
      <p class="muted" style="margin:0 0 6px;font-size:14px">Alt lagres bare på denne telefonen. Ta en kopi av og til, f.eks. til Filer eller iCloud Drive.</p>
      <div class="btnrow"><button class="btn" data-action="export">Eksporter data</button>
      <label class="btn" style="margin:0;color:var(--text);text-align:center">Importer data<input type="file" id="import" accept="application/json,.json" hidden></label></div></div>
    <div class="card"><h2>Om appen</h2><p class="muted" style="margin:0;font-size:14px">
      ${S.foods.length} matvarer · ${S.meals.length} måltider · ${S.templates.length} maler · ${S.workouts.length} økter · ${S.weights.length} innveiinger.<br>
      Scanningen av næringsinnhold skjer helt på telefonen. Ingen bilder lastes opp.</p></div>`;
  $('#import').addEventListener('change', async ev => {
    const file = ev.target.files[0]; if (!file) return;
    try { const data = JSON.parse(await file.text()); if (!data.foods || !data.log) throw 0;
      if (!confirm('Dette erstatter alle data på telefonen med innholdet i fila. Fortsette?')) return;
      const key = S.settings.apiKey; S = Object.assign(defaultState(), data); S.settings = Object.assign(defaultState().settings, data.settings, { apiKey: key }); save(); render(); toast('Data importert');
    } catch (e) { alert('Kunne ikke lese fila.'); }
  });
}
function exportData() {
  const copy = JSON.parse(JSON.stringify(S)); copy.settings.apiKey = '';
  const blob = new Blob([JSON.stringify(copy, null, 1)], { type: 'application/json' });
  const name = `kost-og-loft-${dateKey(new Date())}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: name }).catch(() => {}); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
}

// ---------- Ark og meldinger ----------
function openSheet(html) { $('#sheet').innerHTML = html; $('#sheet-backdrop').classList.remove('hidden'); }
function closeSheet() { $('#sheet-backdrop').classList.add('hidden'); $('#sheet').innerHTML = ''; }
function toast(msg) {
  const t = document.createElement('div'); t.textContent = msg;
  t.style.cssText = 'position:fixed;left:50%;top:calc(14px + env(safe-area-inset-top));transform:translateX(-50%);background:#333a47;color:#fff;padding:10px 16px;border-radius:12px;z-index:50;font-weight:600';
  document.body.appendChild(t); setTimeout(() => t.remove(), 1800);
}
$('#sheet-backdrop').addEventListener('click', e => { if (e.target.id === 'sheet-backdrop') closeSheet(); });

// ---------- Scanner (OCR lokalt på enheten) ----------
let ocrWorker = null, ocrLoading = null, scanStream = null, scanActive = false, scanCallback = null, scanHistory = [];
function getOcr() {
  if (ocrWorker) return Promise.resolve(ocrWorker);
  if (!ocrLoading) {
    const base = new URL('vendor/', location.href).href;
    ocrLoading = Tesseract.createWorker('nor', 1, { workerPath: base + 'worker.min.js', corePath: base + 'core/', langPath: base + 'lang', gzip: true, workerBlobURL: false })
      .then(async w => { await w.setParameters({ tessedit_pageseg_mode: '6' }); ocrWorker = w; return w; })
      .catch(e => { ocrLoading = null; throw e; });
  }
  return ocrLoading;
}

async function openScanner(cb) {
  closeSheet();
  scanCallback = cb; scanHistory = []; scanActive = true;
  ['kcal', 'protein', 'carbs', 'fat'].forEach(k => $('#sv-' + k).textContent = '–');
  $('#scan-use').disabled = true;
  $('#scanner').classList.remove('hidden');
  $('#scan-status').textContent = 'Starter kamera…';
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    const v = $('#scan-video'); v.srcObject = scanStream; await v.play();
  } catch (e) {
    $('#scan-status').textContent = 'Fikk ikke tilgang til kameraet. Sjekk at appen har lov til å bruke kamera.'; return;
  }
  $('#scan-status').textContent = 'Laster tekstgjenkjenning…';
  try { await getOcr(); } catch (e) { $('#scan-status').textContent = 'Kunne ikke laste tekstgjenkjenning.'; return; }
  $('#scan-status').textContent = 'Leser etiketten…';
  scanLoop();
}
function closeScanner() {
  scanActive = false;
  if (scanStream) scanStream.getTracks().forEach(t => t.stop());
  scanStream = null; $('#scan-video').srcObject = null;
  $('#scanner').classList.add('hidden');
}
async function scanLoop() {
  const v = $('#scan-video'); const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { willReadFrequently: true });
  while (scanActive) {
    if (!v.videoWidth) { await new Promise(r => setTimeout(r, 200)); continue; }
    // Klipp ut området inne i rammen (samme proporsjoner som .scan-frame på skjermen)
    const vw = v.videoWidth, vh = v.videoHeight, cw = v.clientWidth, ch = v.clientHeight;
    const scale = Math.max(cw / vw, ch / vh); const offX = (vw * scale - cw) / 2, offY = (vh * scale - ch) / 2;
    const fx = cw * 0.06, fy = ch * 0.10, fw = cw * 0.88, fh = ch * 0.58;
    const sx = (fx + offX) / scale, sy = (fy + offY) / scale, sw = fw / scale, sh = fh / scale;
    const outW = Math.min(1400, Math.max(900, sw)); canvas.width = outW; canvas.height = Math.round(sh * outW / sw);
    ctx.filter = 'grayscale(1) contrast(1.4)';
    ctx.drawImage(v, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    try {
      const { data } = await ocrWorker.recognize(canvas);
      if (!scanActive) break;
      const vals = parseNutrition(data.text);
      if (Object.keys(vals).length) { scanHistory.push(vals); if (scanHistory.length > 6) scanHistory.shift(); }
      showScanValues();
    } catch (e) { await new Promise(r => setTimeout(r, 400)); }
  }
}
function stableValue(key) {
  const counts = {};
  for (const h of scanHistory) if (h[key] != null) counts[h[key]] = (counts[h[key]] || 0) + 1;
  let best = null, bc = 0; for (const [k, c] of Object.entries(counts)) if (c > bc) { best = +k; bc = c; }
  return best;
}
function showScanValues() {
  const k = stableValue('kcal'), p = stableValue('protein'), c = stableValue('carbs'), f = stableValue('fat');
  $('#sv-kcal').textContent = k != null ? r0(k) : '–';
  $('#sv-protein').textContent = p != null ? fmt(p) + ' g' : '–';
  $('#sv-carbs').textContent = c != null ? fmt(c) + ' g' : '–';
  $('#sv-fat').textContent = f != null ? fmt(f) + ' g' : '–';
  $('#scan-use').disabled = k == null && p == null;
  $('#scan-status').textContent = (k != null && p != null) ? 'Funnet! Trykk «Bruk verdiene» når tallene stemmer.' : 'Leser etiketten…';
}

// Tolker tekst fra en norsk (eller engelsk) næringsdeklarasjon. Returnerer verdier per 100 g.
function parseNutrition(raw) {
  let t = raw.toLowerCase()
    .replace(/(\d)[oO](?=\d|\b)/g, '$10')
    .replace(/(\d)\s?,\s?(\d)/g, '$1.$2')
    .replace(/k\s?ca[il1]/g, 'kcal').replace(/kcai|kca1/g, 'kcal');
  const out = {};
  const n = '(\\d{1,4}(?:\\.\\d{1,2})?)';
  // Kalorier: "360 kcal", "kcal 360", "1520 kJ / 360 kcal", "1520/360 kJ/kcal"
  let m = t.match(new RegExp(n + '\\s*kcal'));
  if (m) out.kcal = +m[1];
  if (out.kcal == null && (m = t.match(/kj\s*\/\s*kcal[^\d]{0,8}(\d{2,4})\s*\/\s*(\d{1,3})/))) out.kcal = +m[2];
  if (out.kcal == null && (m = t.match(new RegExp('kcal[^\\d]{0,10}' + n)))) out.kcal = +m[1];
  if (out.kcal == null && (m = t.match(new RegExp(n + '\\s*kj')))) out.kcal = r0(+m[1] / 4.184);
  const grab = re => { const mm = t.match(re); return mm ? +mm[1] : null; };
  const p = grab(new RegExp('(?:prote|rote[il1]n|ote[il1]n)[a-z]*[^\\d\\n]{0,15}' + n));
  const c = grab(new RegExp('(?:karbo|rbohydrat|bohydrat|carbo)[a-zæøå]*[^\\d\\n]{0,15}' + n));
  const f = grab(new RegExp('(?:^|\\n)\\s*\\S?(?:fett|ett|fat)(?![a-zæøå])[^\\d\\n]{0,15}' + n));
  if (out.kcal != null && (out.kcal <= 0 || out.kcal > 950)) delete out.kcal;
  if (p != null && p <= 100) out.protein = p;
  if (c != null && c <= 100) out.carbs = c;
  if (f != null && f <= 100) out.fat = f;
  return out;
}

// ---------- Hendelser ----------
document.addEventListener('click', e => {
  unlockAudio();
  const tabBtn = e.target.closest('#tabs button'); if (tabBtn) return setTab(tabBtn.dataset.tab);
  const el = e.target.closest('[data-action]'); if (!el) return;
  const d = el.dataset; const a = d.action;
  switch (a) {
    case 'day': { if (d.d === '0') UI.date = dateKey(new Date()); else { const x = parseKey(UI.date); x.setDate(x.getDate() + +d.d); UI.date = dateKey(x); } render(); break; }
    case 'add-to-meal': openAddSheet(d.meal); break;
    case 'pick-food': pickFood(d.id); break;
    case 'add-meal-items': addMealItems(d.id); break;
    case 'edit-entry': editEntry(d.meal, d.id); break;
    case 'save-as-meal': saveAsMeal(d.meal); break;
    case 'close-sheet': closeSheet(); break;
    case 'copy-meal': copyMeal(d.meal); break;
    case 'paste-meal': pasteMeal(d.meal); break;
    case 'clear-clip': S.clipboard = null; save(); render(); break;
    case 'copy-yesterday': {
      const yd = parseKey(UI.date); yd.setDate(yd.getDate() - 1);
      pasteEntries((S.log[dateKey(yd)] || {})[UI.addMeal] || [], UI.date, UI.addMeal); closeSheet(); render(); toast('Lagt til fra dagen før'); break;
    }
    case 'calendar': openCalendar(); break;
    case 'add-activity': activitySheet(null); break;
    case 'quick-add': quickSheet(UI.addMeal, null); break;
    case 'claude': openClaude(); break;
    case 'claude-apply': applyClaude(); break;
    case 'goto-settings': closeSheet(); setTab('innstillinger'); break;
    case 'save-claude': S.settings.apiKey = $('#s-key').value.trim(); S.settings.model = $('#s-model').value; save(); toast('Lagret'); break;
    case 'edit-activity': activitySheet(dayLog(UI.date).trening.find(x => x.id === d.id)); break;
    case 'cal-month': openCalendar(d.k); break;
    case 'cal-pick': UI.date = d.k; closeSheet(); setTab('dagbok'); break;
    case 'save-weight': {
      const k = $('#w-date').value || dateKey(new Date()); const kg = num($('#w-kg').value);
      if (!(kg > 20 && kg < 400)) { $('#w-kg').focus(); break; }
      setWeight(k, kg); render(); toast('Innveiing lagret'); break;
    }
    case 'edit-weight': {
      const w = S.weights.find(x => x.date === d.k);
      openSheet(`<h3>${esc(parseKey(w.date).toLocaleDateString('no-NO', { day: 'numeric', month: 'long', year: 'numeric' }))}<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
        <label>Vekt (kg)</label><input id="ew-kg" type="text" inputmode="decimal" autocomplete="off" step="0.1" value="${w.kg}">
        <button class="btn primary wide" id="ew-save">Lagre</button><button class="btn danger wide" id="ew-del">Slett</button>`);
      $('#ew-save').addEventListener('click', () => { const kg = num($('#ew-kg').value); if (kg > 20 && kg < 400) { setWeight(w.date, kg); closeSheet(); render(); } });
      $('#ew-del').addEventListener('click', () => { setWeight(w.date, 0); closeSheet(); render(); });
      break;
    }
    case 'new-food': {
      const inDiary = UI.tab === 'dagbok' && UI.addMeal;
      foodForm(null, null, inDiary ? f => { openAddSheet(UI.addMeal); pickFood(f.id); } : null); break;
    }
    case 'scan-new': {
      const inDiary = UI.tab === 'dagbok' && UI.addMeal;
      openScanner(vals => foodForm(null, vals, inDiary ? f => { openAddSheet(UI.addMeal); pickFood(f.id); } : null)); break;
    }
    case 'edit-food': foodForm(food(d.id)); break;
    case 'new-meal': mealForm(null); break;
    case 'edit-meal': mealForm(S.meals.find(m => m.id === d.id)); break;
    case 'scan-close': closeScanner(); break;
    case 'scan-use': {
      const vals = {}; for (const k of ['kcal', 'protein', 'carbs', 'fat']) { const v = stableValue(k); if (v != null) vals[k] = v; }
      const cb = scanCallback; closeScanner(); if (cb) cb(vals); break;
    }
    case 'new-template': templateForm(null); break;
    case 'edit-template': templateForm(S.templates.find(t => t.id === d.id)); break;
    case 'start-workout': startWorkout(d.id); break;
    case 'toggle-set': toggleSet(+d.ei, +d.si); break;
    case 'add-set': { const ex = S.active.exercises[d.ei]; const last = ex.sets[ex.sets.length - 1]; ex.sets.push({ w: last ? last.w : '', r: last ? last.r : '', done: false }); save(); render(); break; }
    case 'rm-ex': if (confirm('Fjerne øvelsen fra økta?')) { S.active.exercises.splice(+d.ei, 1); save(); render(); } break;
    case 'ex-rest': {
      const ex = S.active.exercises[d.ei];
      const v = prompt(`Pause etter hvert sett i ${ex.name} (sekunder):`, ex.rest);
      if (v != null) { ex.rest = r0(num(v)); save(); render(); } break;
    }
    case 'add-ex': {
      const names = [...new Set([...S.templates.flatMap(t => t.exercises.map(e => e.name)), ...S.workouts.flatMap(w => w.exercises.map(e => e.name))])].sort((a, b) => a.localeCompare(b, 'no'));
      openSheet(`<h3>Legg til øvelse<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
        <label>Øvelse</label><input id="ax-name" list="ax-list" placeholder="F.eks. Markløft"><datalist id="ax-list">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <div class="grid2"><div><label>Sett</label><input id="ax-sets" type="number" inputmode="numeric" value="3"></div><div><label>Reps</label><input id="ax-reps" type="number" inputmode="numeric" value="8"></div></div>
        <label>Foreslått pause (sekunder)</label><input id="ax-rest" type="number" inputmode="numeric" value="120">
        <button class="btn primary wide" id="ax-save">Legg til</button>`);
      $('#ax-save').addEventListener('click', () => { const n = $('#ax-name').value.trim(); if (!n) return;
        S.active.exercises.push(makeExercise(n, Math.max(1, r0(num($('#ax-sets').value))), r0(num($('#ax-reps').value)), r0(num($('#ax-rest').value)))); save(); closeSheet(); render(); });
      break;
    }
    case 'finish-workout': {
      const w = S.active; const doneSets = w.exercises.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0);
      if (!doneSets && !confirm('Ingen sett er huket av. Fullføre likevel?')) break;
      w.end = Date.now(); S.workouts.push(w); S.active = null; S.rest = null; save(); render(); toast('Økt lagret 💪');
      const t = S.templates.find(x => x.id === w.templateId);
      if (t) {
        const changed = w.exercises.some(e => !t.exercises.find(te => te.name === e.name)) || t.exercises.some(te => !w.exercises.find(e => e.name === te.name));
        if (changed && confirm(`Oppdatere malen «${t.name}» med øvelsene fra denne økta?`)) {
          t.exercises = w.exercises.map(e => ({ name: e.name, sets: e.sets.length, reps: e.targetReps || e.sets[0]?.r || 8, rest: e.rest })); save(); render();
        }
      }
      break;
    }
    case 'cancel-workout': if (confirm('Avbryte økta? Det du har ført blir ikke lagret.')) { S.active = null; S.rest = null; save(); render(); } break;
    case 'view-workout': {
      const w = S.workouts.find(x => x.id === d.id);
      openSheet(`<h3>${esc(w.name)}<button class="btn ghost" data-action="close-sheet">Lukk</button></h3>
        <small class="muted">${esc(niceDate(w.date))} · ${parseKey(w.date).toLocaleDateString('no-NO')}</small>
        ${w.exercises.map(e => `<div class="section-title">${esc(e.name)}</div>${e.sets.filter(s => s.done).map((s, i) => `<div class="row"><div class="grow">Sett ${i + 1}</div><div class="num">${fmt(s.w)} kg × ${s.r}</div></div>`).join('') || '<div class="empty">Ingen sett</div>'}`).join('')}
        <button class="btn danger wide" id="vw-del">Slett økt</button>`);
      $('#vw-del').addEventListener('click', () => { if (confirm('Slette økta fra historikken?')) { S.workouts = S.workouts.filter(x => x !== w); save(); closeSheet(); render(); } });
      break;
    }
    case 'rest-adj': S.rest.end += +d.s * 1000; save(); renderRest(); break;
    case 'rest-stop': S.rest = null; save(); renderRest(); break;
    case 'save-goals': S.settings.kcalGoal = r0(num($('#g-kcal').value)) || 2500; S.settings.proteinGoal = r0(num($('#g-protein').value)) || 150; save(); toast('Mål lagret'); break;
    case 'export': exportData(); break;
  }
});

// Oppdater tidsvisning i aktiv økt hvert minutt
setInterval(() => { if (UI.tab === 'trening' && S.active && !document.activeElement?.matches('input')) { const m = Math.floor((Date.now() - S.active.start) / 60000); const s = $('#topbar small'); if (s) s.textContent = m + ' min'; } }, 30000);

// ---------- Tastatur på iPhone ----------
// Arket legges over tastaturet (visualViewport), feltet som får fokus rulles fram, og innholdet markeres så du bare kan skrive.
function syncViewport() {
  const vv = window.visualViewport; if (!vv) return;
  document.documentElement.style.setProperty('--vv-h', vv.height + 'px');
  document.documentElement.style.setProperty('--vv-top', vv.offsetTop + 'px');
  document.body.classList.toggle('kb-open', window.innerHeight - vv.height > 120);
}
if (window.visualViewport) { visualViewport.addEventListener('resize', syncViewport); visualViewport.addEventListener('scroll', syncViewport); }
syncViewport();
document.addEventListener('focusin', e => {
  const el = e.target;
  if (!el.matches('input, textarea, select')) return;
  if (el.matches('input:not([type=file]):not([type=date]):not([type=password])')) setTimeout(() => { try { el.setSelectionRange(0, el.value.length); } catch (_) { el.select(); } }, 0);
  setTimeout(() => { syncViewport(); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 300);
});
document.addEventListener('focusout', () => setTimeout(syncViewport, 100));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (S.active) UI.tab = 'trening';
render();
