import { payRanges, oddsAtLeast, distribution, pct, fmtOneIn, fmtX, BUCKETS, THRESHOLDS, VERSION } from '/core/analyzer.mjs';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { versions: [], version: null, data: null, mode: null, unit: 'bet', range: 'range', chip: 'max', custom: null, tab: 'analysis', verify: {}, dists: new Map() };
const SIZE_COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)'];
const TAG = { pass: 'PASS', caution: 'CAUTION', fail: 'FAIL', info: 'INFO' };

$('analyzerVer').textContent = `Analyzer v${VERSION}`;

async function api(path, opts) {
  const r = await fetch(path, opts);
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function showError(e) { const el = $('error'); el.hidden = !e; el.textContent = e ? String(e.message || e) : ''; }

function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  return { version: h.get('v'), mode: h.get('mode'), tab: h.get('tab'), unit: h.get('unit') };
}
function writeHash() {
  const h = new URLSearchParams({ v: S.version || '', mode: S.mode || '', tab: S.tab, unit: S.unit });
  history.replaceState(null, '', '#' + h.toString());
}

async function boot() {
  try {
    const h = readHash();
    const { versions } = await api('/api/versions');
    S.versions = versions;
    S.version = versions.some((v) => v.name === h.version) ? h.version : versions[0]?.name;
    S.tab = h.tab === 'verify' ? 'verify' : 'analysis';
    S.unit = h.unit === 'cost' ? 'cost' : 'bet';
    S.mode = h.mode;
    await loadVersion(h.mode);
  } catch (e) { showError(e); }
}

async function loadVersion(preferMode) {
  showError(null);
  $('mathDir').textContent = 'Loading…';
  S.data = await api(`/api/analysis?version=${encodeURIComponent(S.version)}`);
  S.dists.clear();
  const names = S.data.modes.map((m) => m.name);
  S.mode = names.includes(S.mode) ? S.mode : names.includes(preferMode) ? preferMode : names[0];
  S.verify = {};
  render();
}

function mode() { return S.data.modes.find((m) => m.name === S.mode); }
function dist(m) {
  if (!S.dists.has(m.name)) S.dists.set(m.name, distribution(m.rows.map(([id, weight, payout]) => ({ id, weight, payout, w: BigInt(weight) }))));
  return S.dists.get(m.name);
}
const unitDiv = (m) => (S.unit === 'cost' ? 100 * m.cost : 100);

function render() {
  writeHash();
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === S.tab));
  $('tab-analysis').hidden = S.tab !== 'analysis';
  $('tab-verify').hidden = S.tab !== 'verify';
  $('mathDir').textContent = S.data.mathDir;
  $('versions').innerHTML = S.versions.map((v) => `<button class="pill ${v.name === S.version ? 'on' : ''}" data-v="${esc(v.name)}" title="${esc(v.dir)}">${esc(v.name)}</button>`).join('');
  $('modes').innerHTML = S.data.modes.map((m) => `<button class="pill ${m.name === S.mode ? 'on' : ''}" data-mode="${esc(m.name)}"><span class="dot ${m.status}"></span>${esc(m.label)}</button>`).join('');
  document.querySelectorAll('#unitSeg button').forEach((b) => b.classList.toggle('on', b.dataset.unit === S.unit));
  document.querySelectorAll('#rangeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.range === S.range));
  if (S.tab === 'analysis') renderAnalysis(); else renderVerify();
}

function renderAnalysis() {
  const d = S.data, m = mode();
  const c = d.counts;
  $('cards').innerHTML = [
    `<div class="card verdict ${d.status}"><div class="k">Overall</div><div class="v ${d.status}-t">${TAG[d.status]}</div><div class="s">${c.pass} pass · ${c.caution} caution · ${c.fail} fail</div></div>`,
    card('RTP', pct(m.rtp, 2), `target ${pct(d.targetRtp, 2)} · spread ${pct(d.rtpSpread, 3)}`),
    card('Events', m.books.toLocaleString('en-US'), `${m.distinctPayouts.toLocaleString('en-US')} distinct payouts`),
    card('Hit rate', pct(m.hitRate), `bust ${pct(m.bustRate)}`),
    card('Volatility', m.volatility, `std ${m.stdX.toFixed(2)}x cost · median win ${fmtX(m.medianWinX)}`),
    card('Max win', fmtX(m.maxWinBet), `1 in ${fmtOneIn(m.maxWinOneIn)}${d.cap ? ` · cap ${fmtX(d.cap)}` : ''}`),
    `<div class="card"><div class="k">Curve</div><div class="v ${m.curve === 'smooth' ? 'pass-t' : 'caution-t'}">${esc(m.curve)}</div><div class="s">${esc(m.label)} · ${m.cost}x cost</div></div>`,
  ].join('');

  const modeFlags = m.flags.map((f) => ({ ...f, scope: m.label }));
  const gameFlags = d.flags.filter((f) => !f.code.startsWith('mode:')).map((f) => ({ ...f, scope: 'Game' }));
  const order = { fail: 0, caution: 1, info: 2, pass: 3 };
  const all = [...modeFlags, ...gameFlags].sort((a, b) => order[a.level] - order[b.level]);
  $('checksHint').textContent = `${m.label} + game-wide`;
  $('flags').innerHTML = all.map((f) => `<li><span class="tag ${f.level}">${TAG[f.level]}</span><span><b>${esc(f.scope)}:</b> ${esc(f.message)}</span></li>`).join('');

  renderCurve(m);
  renderPersonality();
  renderOdds(m);
}
const card = (k, v, s) => `<div class="card"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;

const SEGS = [[0, 0.5, '<0.5×', '#8f8aa0'], [0.5, 1, '0.5–1×', '#0f9f6e'], [1, 2, '1–2×', '#2fe0a0'], [2, 5, '2–5×', '#6b5bd6'], [5, 10, '5–10×', '#9a7cff'], [10, 25, '10–25×', '#e66cf0'], [25, 100, '25–100×', '#ff6aa8'], [100, Infinity, '100×+', '#ffd02a']];
function sizeShares(m) {
  const ds = dist(m), div = 100 * m.cost;
  let tot = 0; for (const e of ds) tot += Number(e.w) * e.payout;
  return SEGS.map(([lo, hi, label, color]) => {
    let s = 0; for (const e of ds) { const x = e.payout / div; if (x > 0 && x >= lo && x < hi) s += Number(e.w) * e.payout; }
    return { label, color, share: tot ? s / tot : 0 };
  });
}
const pctShort = (v) => (v > 0 && v < 0.001 ? '<0.1%' : pct(v));

function renderPersonality() {
  const d = S.data;
  $('personality').innerHTML = d.modes.map((m) => {
    const segs = sizeShares(m);
    const badge = m.name === S.mode ? '<span class="badge sel">SELECTED</span>' : m.status !== 'pass' ? `<span class="badge ${m.status}" title="${esc(m.flags.filter((f) => f.level === m.status).map((f) => f.message).join('\n'))}">${TAG[m.status]}</span>` : '';
    const odds = isFinite(m.maxWinOneIn) ? (m.maxWinOneIn >= 1e6 ? `1 in<br>${Math.round(m.maxWinOneIn).toLocaleString('en-US')}` : `1 in ${fmtOneIn(m.maxWinOneIn)}`) : 'never';
    const bar = (v, cls) => `<div class="track"><span class="${cls}" style="width:${Math.max(v > 0 ? 1.5 : 0, Math.min(100, v * 100)).toFixed(2)}%"></span></div>`;
    return `<div class="pp-row ${m.name === S.mode ? 'sel' : ''}" data-mode="${esc(m.name)}">
      <div class="pp-mode"><div><b>${esc(m.label)}</b>${badge}</div><small>${pct(m.rtp, 2)} RTP · ${m.cost}× ${m.cost === 1 ? 'stake' : 'cost'}</small></div>
      <div class="pp-odds"><div class="yellow">${odds}</div><small>${m.cost === 1 ? `${fmtX(m.maxWinBet)} payout` : `${fmtX(m.maxWinCost)} stake · ${fmtX(m.maxWinBet)} base`}</small></div>
      <div class="pp-metric"><b class="pass-t">${pct(m.stakeBack)}</b>${bar(m.stakeBack, 'mint')}</div>
      <div class="pp-metric"><b class="pink-t">${pctShort(m.topHeavy)}</b>${bar(m.topHeavy, 'heat')}</div>
      <div class="pp-size">
        <div class="pp-size-top"><span>Bust <b>${pct(m.bustRate)}</b></span><span>Net win <b>${pct(m.netWin)}</b></span></div>
        <div class="sizebar">${segs.map((g) => g.share > 0 ? `<span style="width:${(g.share * 100).toFixed(3)}%;background:${g.color}" title="${g.label}: ${pct(g.share)} of RTP"></span>` : '').join('')}</div>
        <div class="seglegend">${segs.filter((g) => g.share >= 0.08).map((g) => `<span><i style="background:${g.color}"></i>${g.label} <b>${Math.round(g.share * 100)}%</b></span>`).join('')}</div>
      </div></div>`;
  }).join('');
}

function renderOdds(m) {
  const ds = dist(m), div = unitDiv(m);
  const unit = S.unit === 'cost' ? 'x cost' : 'x bet';
  $('oddsMode').textContent = `· ${m.label}`;
  $('customUnit').textContent = unit;
  const maxX = m.maxWinBet * 100 / div;
  const chips = [...THRESHOLDS.map((t) => ({ key: String(t), x: t, label: fmtX(t).replace(',000x', 'kx') })), { key: 'max', x: maxX, label: 'max' }];
  $('chips').innerHTML = chips.map((c) => `<button class="chip ${S.custom == null && S.chip === c.key ? 'on' : ''}" data-chip="${c.key}">${esc(c.label)}</button>`).join('');
  const target = S.custom != null ? S.custom : (chips.find((c) => c.key === S.chip) || chips[chips.length - 1]).x;
  const r = oddsAtLeast(ds, target, div);
  const what = m.cost === 1 ? 'spins' : 'buys';
  const n = m.cost === 1 ? 100 : 10;
  const inN = 1 - Math.pow(1 - r.prob, n);
  $('oddsResult').innerHTML = `
    <div class="yellow huge">${isFinite(r.oneIn) ? '1 in ' + Math.round(r.oneIn).toLocaleString('en-US') : 'never'}</div>
    <div class="odds-sub">${what} to land ${esc(fmtX(target))}${S.unit === 'cost' ? ' cost' : ''}+</div>
    <div class="odds-sub dim">${pct(r.prob)} per ${what.slice(0, -1)} · ${pct(inN)} in ${n} ${what} · ${pct(r.rtpShare)} of RTP</div>`;
  if (S.custom == null) $('customX').placeholder = String(Math.round(target * 100) / 100);
  const ranges = payRanges(ds, div, BUCKETS);
  let rows;
  if (S.range === 'better') {
    const cut = BUCKETS.filter(([lo]) => lo > 0).map(([lo]) => lo);
    rows = [0.0001, ...cut].map((x) => ({ label: x === 0.0001 ? 'any win' : `${fmtX(x)}+`, ...oddsAtLeast(ds, x, div), books: ds.filter((e) => e.payout >= x * div).reduce((s, e) => s + e.books, 0) }));
    rows = rows.filter((r, i) => i === 0 || rows[i - 1].prob > 0);
  } else {
    const lastNZ = ranges.reduce((a, r, i) => (r.prob > 0 ? i : a), 0);
    const firstNZ = ranges.findIndex((r, i) => i > 0 && r.prob > 0);
    rows = [ranges[0], ...ranges.slice(firstNZ > 0 ? firstNZ : 1, lastNZ + 1)];
  }
  const maxShare = Math.max(...rows.map((r) => r.rtpShare), 1e-9);
  const evenX = S.unit === 'cost' ? 1 : m.cost;
  $('ranges').innerHTML = `<tr><th>Payout (${unit})</th><th class="n">Books</th><th class="n">Chance</th><th class="n">1 in N</th><th class="n">Share of RTP</th></tr>` +
    rows.map((r) => `<tr class="${r.prob === 0 ? 'zero' : ''}"><td>${esc(r.label)}${S.range === 'range' && r.hi > 0 && evenX >= r.lo && evenX < r.hi ? ' <span class="even">• even</span>' : ''}</td><td class="n">${r.books.toLocaleString('en-US')}</td><td class="n">${pct(r.prob)}</td><td class="n">${isFinite(r.oneIn) ? fmtOneIn(r.oneIn) : 'never'}</td>
      <td class="n"><div class="share">${pct(r.rtpShare)}<div class="bar"><span style="width:${(r.rtpShare / maxShare * 100).toFixed(2)}%"></span></div></div></td></tr>`).join('');
}

function renderCurve(m) {
  const tiers = m.ranges.slice(1);
  const first = tiers.findIndex((r) => r.prob > 0);
  const last = tiers.reduce((a, r, i) => (r.prob > 0 ? i : a), -1);
  const sh = tiers.slice(Math.max(0, first), last + 1);
  const bad = new Set();
  for (const f of m.flags) if (f.tier && (f.level === 'caution' || f.level === 'fail')) bad.add(f.tier);
  const W = 640, H = 230, pl = 44, pb = 46, pt = 12, pr = 8;
  const vals = sh.map((r) => (r.prob > 0 ? Math.log10(r.oneIn) : null));
  const maxV = Math.max(1, Math.ceil(Math.max(...vals.filter((v) => v != null))));
  const bw = (W - pl - pr) / Math.max(1, sh.length);
  const y = (v) => pt + (H - pt - pb) * (v / maxV);
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Pay curve">`;
  for (let k = 0; k <= maxV; k += Math.max(1, Math.ceil(maxV / 6))) {
    svg += `<line class="axis" x1="${pl}" x2="${W - pr}" y1="${y(k)}" y2="${y(k)}" stroke-dasharray="2 4"/><text x="${pl - 6}" y="${y(k) + 3}" text-anchor="end">${axisLabel(k)}</text>`;
  }
  const pts = [];
  sh.forEach((r, i) => {
    const x = pl + i * bw + bw * 0.15, w = bw * 0.7;
    const v = vals[i];
    if (v != null) {
      const top = y(0), hgt = y(v) - y(0);
      svg += `<rect x="${x}" y="${top}" width="${w}" height="${Math.max(1, hgt)}" rx="3" fill="${bad.has(r.label) ? 'var(--amber)' : 'url(#g)'}" opacity="${bad.has(r.label) ? 0.95 : 0.85}"><title>${r.label}: 1 in ${fmtOneIn(r.oneIn)}</title></rect>`;
      pts.push(`${x + w / 2},${y(v)}`);
    } else {
      svg += `<text x="${x + w / 2}" y="${y(0) + 14}" text-anchor="middle" fill="var(--red)">gap</text>`;
    }
    svg += `<text transform="translate(${x + w / 2},${H - pb + 10}) rotate(40)" text-anchor="start">${r.label}</text>`;
  });
  svg += `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--mint)" stroke-width="1.5" opacity=".8"/>`;
  svg += `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#6fe3cc"/></linearGradient></defs></svg>`;
  $('curve').innerHTML = svg + `<div class="legend"><span><i style="background:linear-gradient(#8b5cf6,#6fe3cc)"></i>tier (x cost), deeper = rarer</span><span><i style="background:var(--amber)"></i>flagged tier</span></div>`;
}

const axisLabel = (k) => ['1', '10', '100', '1k', '10k', '100k', '1M', '10M', '100M', '1B', '10B', '100B', '1T', '10T', '100T'][k] ?? `1e${k}`;

// ---------- verify tab ----------

function renderVerify() {
  const m = mode();
  const rows = S.data.modes.map((x) => {
    const v = S.verify[x.name];
    if (!v) return `<tr><td class="mode-name">${esc(x.label)}<small>${esc(x.events)}</small></td><td class="n">${x.books}</td><td colspan="6" class="muted">not checked yet</td></tr>`;
    if (v === 'loading') return `<tr><td class="mode-name">${esc(x.label)}</td><td class="n">${x.books}</td><td colspan="6" class="muted">checking…</td></tr>`;
    return `<tr><td class="mode-name">${esc(x.label)}<small>${v.ms ?? '-'} ms</small></td><td class="n">${v.lookupRows ?? '-'}</td><td class="n">${v.books ?? '-'}</td><td class="n">${v.missing ?? '-'}</td><td class="n">${v.mismatched ?? '-'}</td><td class="n">${v.finalMismatch ?? '-'}</td><td class="n">${v.extra ?? '-'}</td>
      <td><span class="tag ${v.status}">${TAG[v.status]}</span> ${v.issues?.length ? `<small class="muted">${esc(v.issues.slice(0, 3).join('; '))}</small>` : ''}</td></tr>`;
  }).join('');
  $('verifyTbl').innerHTML = `<tr><th>Mode</th><th class="n">Lookup rows</th><th class="n">Books</th><th class="n">Missing</th><th class="n">Payout mismatch</th><th class="n">finalWin mismatch</th><th class="n">Unreferenced</th><th>Result</th></tr>` + rows;
  $('drawMode').textContent = `· ${m.label}`;
}

async function verifyAll() {
  const btn = $('verifyAll'); btn.disabled = true;
  for (const m of S.data.modes) {
    S.verify[m.name] = 'loading'; renderVerify();
    try { const r = await api(`/api/verify?version=${encodeURIComponent(S.version)}&mode=${encodeURIComponent(m.name)}`); S.verify[m.name] = r.results[0]; }
    catch (e) { S.verify[m.name] = { status: 'fail', issues: [e.message] }; }
    renderVerify();
  }
  btn.disabled = false;
}

async function draw() {
  const m = mode();
  let r = Number($('drawR').value);
  if (!(r >= 0 && r < 1)) { r = Math.random(); $('drawR').value = r.toFixed(9); }
  let W = 0n; for (const [, w] of m.rows) W += BigInt(w);
  const scale = 10n ** 15n;
  const pick = (W * BigInt(Math.floor(r * 1e15))) / scale;
  let acc = 0n, chosen = m.rows[m.rows.length - 1];
  for (const row of m.rows) { acc += BigInt(row[1]); if (pick < acc) { chosen = row; break; } }
  const [id, weight, payout] = chosen;
  $('drawOut').innerHTML = '<p class="hint">Loading book…</p>';
  try {
    const b = await api(`/api/book?version=${encodeURIComponent(S.version)}&mode=${encodeURIComponent(m.name)}&id=${id}`);
    const types = {};
    for (const e of b.book.events || []) types[e.type] = (types[e.type] || 0) + 1;
    const json = JSON.stringify(b.book, null, 1);
    $('drawOut').innerHTML = `<div class="kv">
      <div><span>Pick</span><b>${pick.toLocaleString('en-US')}</b><small class="muted">of ${W.toLocaleString('en-US')}</small></div>
      <div><span>Book id</span><b>${id}</b></div>
      <div><span>Chance of this book</span><b>1 in ${fmtOneIn(Number(W) / weight)}</b></div>
      <div><span>Payout</span><b>${fmtX(payout / 100)} bet</b><small class="muted">${fmtX(payout / 100 / m.cost)} cost</small></div>
      <div><span>Book payout matches</span><b class="${b.payout === payout ? 'pass-t' : 'fail-t'}">${b.payout === payout ? 'yes' : 'NO'}</b></div>
      <div><span>Events</span><b>${(b.book.events || []).length}</b></div></div>
      <div class="evtypes">${Object.entries(types).map(([k, v]) => `<span>${esc(k)} ×${v}</span>`).join('')}</div>
      <details><summary class="muted">Raw book JSON (${(json.length / 1024).toFixed(1)} KB)</summary><pre class="json">${esc(json.length > 60000 ? json.slice(0, 60000) + '\n… truncated' : json)}</pre></details>`;
  } catch (e) { $('drawOut').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

// ---------- events ----------

document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button, [data-mode]');
  if (!t) return;
  if (t.dataset.tab) { S.tab = t.dataset.tab; render(); }
  else if (t.dataset.v) { S.version = t.dataset.v; try { await loadVersion(S.mode); } catch (e) { showError(e); } }
  else if (t.dataset.mode) { S.mode = t.dataset.mode; S.custom = null; $('customX').value = ''; render(); }
  else if (t.dataset.unit) { S.unit = t.dataset.unit; render(); }
  else if (t.dataset.range) { S.range = t.dataset.range; render(); }
  else if (t.dataset.chip) { S.chip = t.dataset.chip; S.custom = null; $('customX').value = ''; render(); }
  else if (t.id === 'verifyAll') verifyAll();
  else if (t.id === 'drawRandom') { $('drawR').value = Math.random().toFixed(9); draw(); }
  else if (t.id === 'drawGo') draw();
  else if (t.id === 'addVersion') {
    const dir = prompt('Path to a Stake Engine math folder (the one with index.json):');
    if (!dir) return;
    const name = prompt('Name for this version:', '') || undefined;
    try { const r = await api('/api/versions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dir, name }) }); S.versions = r.versions; S.version = r.added; await loadVersion(S.mode); }
    catch (e) { showError(e); }
  }
});
$('customX').addEventListener('input', (e) => { const v = Number(e.target.value); S.custom = e.target.value !== '' && v >= 0 ? v : null; renderOdds(mode()); document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', S.custom == null && c.dataset.chip === S.chip)); });

boot();
