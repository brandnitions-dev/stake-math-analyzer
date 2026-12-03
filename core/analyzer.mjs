// Stake Engine math analyzer: exact statistics from lookup tables.
// Pure ES module (no Node APIs) so the dashboard, CLI, HTTP API and MCP server share it.
//
// Lookup table format (lookUpTable_<mode>_0.csv): id,weight,payoutMultiplier
//   payoutMultiplier is an integer in hundredths of the BASE bet (250 = 2.5x bet).
// A mode's "cost" (index.json) is what one round costs in base bets (bonus buy = 100, etc.).
// "x cost" figures divide the payout by the mode cost; "x bet" figures use the base bet.

export const VERSION = '1.0.0';

// Pay-range buckets, expressed in multiples of the chosen unit (cost or bet).
export const BUCKETS = [
  [0, 0, '0x'], [0, 0.25, '<0.25x'], [0.25, 0.5, '0.25-0.5x'], [0.5, 1, '0.5-1x'],
  [1, 2, '1-2x'], [2, 5, '2-5x'], [5, 10, '5-10x'], [10, 25, '10-25x'], [25, 50, '25-50x'],
  [50, 100, '50-100x'], [100, 250, '100-250x'], [250, 500, '250-500x'], [500, 1000, '500-1kx'],
  [1000, 2500, '1k-2.5kx'], [2500, 5000, '2.5k-5kx'], [5000, 10000, '5k-10kx'],
  [10000, 25000, '10k-25kx'], [25000, 50000, '25k-50kx'], [50000, Infinity, '50kx+'],
];

// RTP-by-payout-size segments (x cost).
export const SIZE_SEGMENTS = [
  [0, 1, 'under 1x'], [1, 10, '1-10x'], [10, 100, '10-100x'], [100, 1000, '100-1kx'], [1000, Infinity, '1kx+'],
];

export const THRESHOLDS = [100, 500, 1000, 5000, 10000];

export const DEFAULT_OPTIONS = {
  targetRtp: null,          // e.g. 0.965; null = use the mean RTP of all modes
  rtpTolerance: 0.0005,     // allowed |mode RTP - target| (0.05 percentage points)
  rtpSpread: 0.005,         // allowed max-min RTP across modes (0.5 pp)
  cap: null,                // max win in x bet, e.g. 50000; null = no cap check
  absurdOneIn: 1e9,         // caution when a reachable tier is rarer than 1 in this
  impossibleOneIn: 1e11,    // fail when a reachable tier is rarer than 1 in this (trillions)
  cliffRatio: 25,           // caution when odds drop more than this between adjacent tiers
  reboundRatio: 3,          // caution when a tier is this much more likely than the dip before it
  bustCaution: 0.8,         // caution when this share of rounds pays nothing
  topHeavyCaution: 0.5,     // caution when this share of RTP comes from >=100x cost wins
  thinTierProb: 0.005,      // a tier holding at least this probability...
  thinTierBooks: 8,         // ...should be backed by at least this many distinct books
};

// ---------- parsing ----------

export function parseLookupCsv(text) {
  const rows = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < 3) throw new Error(`Bad lookup row: "${line}"`);
    const [id, weight, payout] = parts.map((s) => s.trim());
    if (!/^\d+$/.test(weight) || !/^\d+$/.test(payout)) {
      if (rows.length === 0 && /[a-z]/i.test(line)) continue; // header row
      throw new Error(`Non-integer weight/payout in row: "${line}"`);
    }
    rows.push({ id: Number(id), weight: Number(weight), payout: Number(payout), w: BigInt(weight), p: BigInt(payout) });
  }
  return rows;
}

// ---------- helpers ----------

const big = (n) => (typeof n === 'bigint' ? n : BigInt(Math.round(n)));
const ratio = (num, den, scale = 15) => {
  // exact bigint ratio -> Number with `scale` digits
  if (den === 0n) return NaN;
  const s = 10n ** BigInt(scale);
  return Number((num * s) / den) / Number(s);
};

export function titleize(name) {
  return String(name).split(/[_\-\s]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

// Aggregate rows by payout: [{payout (hundredths of bet), w (bigint), books}] ascending.
export function distribution(rows) {
  const m = new Map();
  for (const r of rows) {
    const e = m.get(r.payout) || { payout: r.payout, w: 0n, books: 0 };
    e.w += r.w ?? big(r.weight); e.books += 1; m.set(r.payout, e);
  }
  return [...m.values()].sort((a, b) => a.payout - b.payout);
}

function totals(dist) {
  let W = 0n, WP = 0n;
  for (const d of dist) { W += d.w; WP += d.w * BigInt(d.payout); }
  return { W, WP };
}

// unitDiv: payout hundredths per 1 unit (cost mode: 100*cost; bet mode: 100)
export function payRanges(dist, unitDiv, buckets = BUCKETS) {
  const { W, WP } = totals(dist);
  return buckets.map(([lo, hi, label]) => {
    let w = 0n, wp = 0n, books = 0;
    for (const d of dist) {
      const x = d.payout / unitDiv;
      const inside = hi === 0 ? x === 0 : lo === 0 ? x > 0 && x < hi : x >= lo && x < hi;
      if (inside) { w += d.w; wp += d.w * BigInt(d.payout); books += d.books; }
    }
    const prob = ratio(w, W);
    return { label, lo, hi, books, prob, oneIn: w > 0n ? ratio(W, w, 6) : Infinity, rtpShare: WP > 0n ? ratio(wp, WP) : 0 };
  });
}

// P(payout >= x units) and 1-in-N
export function oddsAtLeast(dist, x, unitDiv) {
  const { W, WP } = totals(dist);
  let w = 0n, wp = 0n;
  const thr = x * unitDiv;
  for (const d of dist) if (d.payout >= thr - 1e-9) { w += d.w; wp += d.w * BigInt(d.payout); }
  return { x, prob: ratio(w, W), oneIn: w > 0n ? ratio(W, w, 6) : Infinity, rtpShare: WP > 0n ? ratio(wp, WP) : 0 };
}

function shareWhere(dist, pred) {
  const { W } = totals(dist);
  let w = 0n; for (const d of dist) if (pred(d)) w += d.w;
  return ratio(w, W);
}
function rtpShareWhere(dist, pred) {
  const { WP } = totals(dist);
  let wp = 0n; for (const d of dist) if (pred(d)) wp += d.w * BigInt(d.payout);
  return WP > 0n ? ratio(wp, WP) : 0;
}

export function volatilityClass(std) {
  if (std < 10) return 'Low';
  if (std < 30) return 'Medium';
  if (std < 80) return 'High';
  return 'Very high';
}

// ---------- per-mode analysis ----------

export function analyzeMode(mode, rows, options = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const cost = Number(mode.cost) || 1;
  const costDiv = 100 * cost;
  const dist = distribution(rows);
  const { W, WP } = totals(dist);
  const rtp = ratio(WP, W * 100n) / cost;
  let e2 = 0;
  for (const d of dist) { const x = d.payout / costDiv; e2 += ratio(d.w, W) * x * x; }
  const std = Math.sqrt(Math.max(0, e2 - rtp * rtp));
  const hit = shareWhere(dist, (d) => d.payout > 0);
  const stakeBack = shareWhere(dist, (d) => d.payout >= costDiv);
  const netWin = shareWhere(dist, (d) => d.payout > costDiv);
  const top = dist[dist.length - 1];
  const maxBet = top ? top.payout / 100 : 0;
  // weighted median of winning rounds (x cost)
  let medianWin = 0;
  { const wins = dist.filter((d) => d.payout > 0); let tw = 0n; for (const d of wins) tw += d.w;
    let acc = 0n; for (const d of wins) { acc += d.w; if (acc * 2n >= tw) { medianWin = d.payout / costDiv; break; } } }

  const ranges = payRanges(dist, costDiv);
  const rtpBySize = SIZE_SEGMENTS.map(([lo, hi, label]) => ({
    label, share: rtpShareWhere(dist, (d) => { const x = d.payout / costDiv; return x > 0 && x >= lo && x < hi; }),
  }));
  const topHeavy = rtpShareWhere(dist, (d) => d.payout / costDiv >= 100);
  const thresholds = Object.fromEntries(THRESHOLDS.map((t) => [t, oddsAtLeast(dist, t, 100)])); // x bet

  const curve = curveCheck(ranges, o);
  const flags = [...curve.flags];
  const bust = 1 - hit;
  if (bust >= o.bustCaution) flags.push({ level: 'caution', code: 'bust', message: `${pct(bust)} of rounds pay nothing` });
  if (topHeavy >= o.topHeavyCaution) flags.push({ level: 'caution', code: 'top-heavy', message: `${pct(topHeavy)} of RTP comes from wins of 100x cost or more` });
  if (o.cap != null) {
    if (maxBet > o.cap + 1e-9) flags.push({ level: 'fail', code: 'cap', message: `Max win ${fmtX(maxBet)} bet exceeds the ${fmtX(o.cap)} cap` });
    else if (Math.abs(maxBet - o.cap) < 1e-9) flags.push({ level: 'pass', code: 'cap', message: `Cap ${fmtX(o.cap)} reachable, 1 in ${fmtOneIn(ratio(W, top.w, 6))}` });
    else flags.push({ level: 'info', code: 'cap', message: `Max win ${fmtX(maxBet)} bet, below the ${fmtX(o.cap)} cap` });
  }
  if (o.targetRtp != null && Math.abs(rtp - o.targetRtp) > o.rtpTolerance) {
    flags.push({ level: 'fail', code: 'rtp', message: `RTP ${pct(rtp, 3)} is off target ${pct(o.targetRtp, 2)}` });
  }

  return {
    name: mode.name,
    label: mode.label || titleize(mode.name),
    cost,
    books: rows.length,
    distinctPayouts: dist.length,
    totalWeight: W.toString(),
    rtp,
    hitRate: hit,
    bustRate: bust,
    stakeBack,
    netWin,
    meanX: rtp,
    stdX: std,
    cv: rtp > 0 ? std / rtp : 0,
    volatility: volatilityClass(std),
    medianWinX: medianWin,
    maxWinBet: maxBet,
    maxWinCost: maxBet / cost,
    maxWinOneIn: top ? ratio(W, top.w, 6) : Infinity,
    topHeavy,
    rtpBySize,
    ranges,
    thresholds,
    curve: curve.verdict,
    flags,
    status: statusOf(flags),
    rows: rows.map((r) => [r.id, r.weight, r.payout]),
  };
}

// Realistic-curve check on the x-cost pay ranges.
export function curveCheck(ranges, o = DEFAULT_OPTIONS) {
  const flags = [];
  const win = ranges.slice(1); // skip 0x
  const first = win.findIndex((r) => r.prob > 0);
  let last = -1; win.forEach((r, i) => { if (r.prob > 0) last = i; });
  let bumpy = false, rare = false;
  if (first < 0) return { verdict: 'no wins', flags: [{ level: 'fail', code: 'no-wins', message: 'Mode never pays' }] };
  for (let i = first; i <= last; i++) {
    const r = win[i];
    if (r.prob === 0) {
      bumpy = true;
      flags.push({ level: 'caution', code: 'gap', tier: r.label, message: `Gap: no outcomes at ${r.label} but outcomes above it` });
      continue;
    }
    if (r.oneIn >= o.impossibleOneIn) { rare = true; flags.push({ level: 'fail', code: 'absurd-odds', tier: r.label, message: `${r.label} at 1 in ${fmtOneIn(r.oneIn)} looks fake to players` }); }
    else if (r.oneIn >= o.absurdOneIn) { rare = true; flags.push({ level: 'caution', code: 'absurd-odds', tier: r.label, message: `${r.label} at 1 in ${fmtOneIn(r.oneIn)} is extremely rare` }); }
    const prev = win[i - 1];
    if (i > first && prev && prev.prob > 0) {
      const earlierMax = Math.max(0, ...win.slice(first, i - 1).map((x) => x.prob));
      if (r.prob > o.reboundRatio * prev.prob && earlierMax > prev.prob) {
        bumpy = true;
        flags.push({ level: 'caution', code: 'rebound', tier: r.label, message: `Bump: ${r.label} is ${(r.prob / prev.prob).toFixed(1)}x more likely than ${prev.label} below it` });
      }
      if (prev.prob / r.prob > o.cliffRatio) {
        bumpy = true;
        flags.push({ level: 'caution', code: 'cliff', tier: r.label, message: `Cliff: odds fall ${Math.round(prev.prob / r.prob)}x from ${prev.label} to ${r.label}` });
      }
    }
    if (r.prob >= o.thinTierProb && r.books < o.thinTierBooks) {
      flags.push({ level: 'caution', code: 'thin-tier', tier: r.label, message: `${pct(r.prob)} of rounds land in ${r.label} from only ${r.books} book${r.books === 1 ? '' : 's'}` });
    }
  }
  const verdict = bumpy ? 'bumpy' : rare ? 'smooth, extreme tail' : 'smooth';
  if (!bumpy && !rare) flags.unshift({ level: 'pass', code: 'curve', message: 'Pay curve decays smoothly' });
  return { verdict, flags };
}

export function statusOf(flags) {
  if (flags.some((f) => f.level === 'fail')) return 'fail';
  if (flags.some((f) => f.level === 'caution')) return 'caution';
  return 'pass';
}

// ---------- whole game ----------

// modes: [{name,cost,label?,rows}]
export function analyzeGame(modes, options = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const pre = modes.map((m) => ({ m, rtp: (() => { const { W, WP } = totals(distribution(m.rows)); return ratio(WP, W * 100n) / (Number(m.cost) || 1); })() }));
  const meanRtp = pre.reduce((s, x) => s + x.rtp, 0) / Math.max(1, pre.length);
  const target = o.targetRtp ?? meanRtp;
  const analyzed = modes.map((m) => analyzeMode(m, m.rows, { ...o, targetRtp: target }));
  const rtps = analyzed.map((a) => a.rtp);
  const spread = rtps.length ? Math.max(...rtps) - Math.min(...rtps) : 0;
  const flags = [];
  flags.push(spread > o.rtpSpread
    ? { level: 'fail', code: 'rtp-spread', message: `RTP spread across modes is ${pct(spread, 3)} (limit ${pct(o.rtpSpread, 2)})` }
    : { level: 'pass', code: 'rtp-spread', message: `All modes within ${pct(spread, 3)} RTP of each other` });
  if (o.cap != null) {
    const maxAll = Math.max(...analyzed.map((a) => a.maxWinBet));
    flags.push(maxAll > o.cap + 1e-9
      ? { level: 'fail', code: 'cap', message: `Highest payout ${fmtX(maxAll)} exceeds the ${fmtX(o.cap)} cap` }
      : { level: 'pass', code: 'cap', message: `No payout above the ${fmtX(o.cap)} cap (highest ${fmtX(maxAll)})` });
  }
  for (const a of analyzed) {
    if (a.status !== 'pass') flags.push({ level: a.status, code: `mode:${a.name}`, message: `${a.label}: ${a.flags.filter((f) => f.level === a.status).map((f) => f.message).join('; ')}` });
  }
  return {
    analyzer: VERSION,
    targetRtp: target,
    targetRtpSource: o.targetRtp == null ? 'mean of modes' : 'configured',
    cap: o.cap,
    rtpSpread: spread,
    modes: analyzed,
    flags,
    status: statusOf(flags),
    counts: {
      pass: analyzed.filter((a) => a.status === 'pass').length,
      caution: analyzed.filter((a) => a.status === 'caution').length,
      fail: analyzed.filter((a) => a.status === 'fail').length,
    },
  };
}

// ---------- formatting ----------

export function pct(v, digits) {
  if (!isFinite(v)) return '-';
  const p = v * 100;
  if (digits != null) return `${p.toFixed(digits)}%`;
  if (p === 0) return '0%';
  if (p >= 10) return `${p.toFixed(1)}%`;
  if (p >= 0.01) return `${p.toFixed(2)}%`;
  return `${p.toPrecision(2)}%`;
}

export function fmtOneIn(n) {
  if (!isFinite(n)) return 'never';
  if (n < 10) return n.toFixed(1);
  if (n < 1e6) return Math.round(n).toLocaleString('en-US');
  const units = [[1e12, ' trillion'], [1e9, ' billion'], [1e6, ' million']];
  for (const [u, s] of units) if (n >= u) return `${(n / u).toFixed(n / u >= 100 ? 0 : 2)}${s}`;
  return String(n);
}

export function fmtX(x) {
  if (!isFinite(x)) return '-';
  if (x >= 1000) return `${Math.round(x).toLocaleString('en-US')}x`;
  if (x >= 10) return `${x.toFixed(1).replace(/\.0$/, '')}x`;
  return `${x.toFixed(2).replace(/0$/, '').replace(/\.0$/, '')}x`;
}
