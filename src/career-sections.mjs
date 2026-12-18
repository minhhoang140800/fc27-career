// Career-mode sections inside a decoded FC 27 save payload (see career-save.mjs).
// FC 27 dropped the FC 26 section name tags, but the record layouts are unchanged:
//   standings 23 B: FF 01, u16 index (1-based, sequential), u16 group, i32 team, u8 slot,
//                   5×u8 home (W D L GF GA), 5×u8 away, u8 points, u8 reserved
//   fixtures  22 B: FF 01, u16 index, u16 competition, u8 round, u32 date yyyyMMdd, u16 time HHmm,
//                   u16 home standing, u8 goals, u8 pens, u16 away standing, u8 goals, u8 pens, u8 status
//                   (0 not played, 1 regular time, 2 extra time, 3 penalties); 0xFF = no score
// Records are located by scanning, so cancelled / empty records between blocks do not hide the rest.

// yyyyMMdd that exists on the calendar (no 20260231)
const isValidDate = (d) => {
  const y = Math.floor(d / 10000); const m = Math.floor(d / 100) % 100; const day = d % 100;
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(y, m, 0)).getUTCDate();
};

export function findStandings(p) {
  // the standings block is one long run of sequential indexes; take the longest run
  let best = { start: -1, count: 0 };
  for (let s = 0; s + 23 <= p.length; s++) {
    // a standings block starts at index 1
    if (p[s] !== 0xff || p[s + 1] !== 0x01 || p.readUInt16LE(s + 2) !== 1) continue;
    let n = 0; let i = s;
    while (i + 23 <= p.length && p[i] === 0xff && p[i + 1] === 0x01 && (n === 0 || p.readUInt16LE(i + 2) === p.readUInt16LE(i - 21) + 1)) { n++; i += 23; }
    if (n > best.count) best = { start: s, count: n };
    if (n > 50) s = i - 1;
  }
  const list = [];
  for (let k = 0; k < best.count; k++) {
    const i = best.start + k * 23;
    list.push({
      offset: i,
      index: p.readUInt16LE(i + 2),
      groupId: p.readUInt16LE(i + 4),
      teamId: p.readInt32LE(i + 6),
      slot: p[i + 10],
      home: { w: p[i + 11], d: p[i + 12], l: p[i + 13], gf: p[i + 14], ga: p[i + 15] },
      away: { w: p[i + 16], d: p[i + 17], l: p[i + 18], gf: p[i + 19], ga: p[i + 20] },
      points: p[i + 21]
    });
  }
  return { start: best.start, standings: list };
}

export function findFixtures(p, standingsByIndex) {
  // every 22-byte record with the FF 01 lead, a real date, a valid status and both sides
  // pointing at known standing slots; then keep the 22-byte aligned family with most hits
  const hits = [];
  for (let i = 0; i + 22 <= p.length; i++) {
    if (p[i] !== 0xff || p[i + 1] !== 0x01) continue;
    const date = p.readUInt32LE(i + 7);
    if (!isValidDate(date)) continue;
    const status = p[i + 21];
    if (status > 3) continue;
    const hs = p.readUInt16LE(i + 13); const as = p.readUInt16LE(i + 17);
    if (!standingsByIndex.has(hs) || !standingsByIndex.has(as) || hs === as) continue;
    hits.push(i);
  }
  // Group hits into blocks of back-to-back 22-byte records (blocks may sit at different
  // alignments); keep every block of 3+ records, and drop overlapping hits of other alignments.
  const blocks = [];
  for (const i of hits) {
    const last = blocks[blocks.length - 1];
    if (last && i - last[last.length - 1] === 22) last.push(i);
    else if (!last || i >= last[last.length - 1] + 22) blocks.push([i]);
  }
  const g = (v) => (v === 0xff ? null : v);
  return blocks.filter((b) => b.length >= 3).flat().map((i) => {
    const home = standingsByIndex.get(p.readUInt16LE(i + 13));
    const away = standingsByIndex.get(p.readUInt16LE(i + 17));
    return {
      offset: i,
      index: p.readUInt16LE(i + 2),
      competitionId: p.readUInt16LE(i + 4),
      round: p[i + 6],
      date: p.readUInt32LE(i + 7),
      time: p.readUInt16LE(i + 11),
      home: { standingIndex: home.index, teamId: home.teamId, goals: g(p[i + 15]), penalties: g(p[i + 16]) },
      away: { standingIndex: away.index, teamId: away.teamId, goals: g(p[i + 19]), penalties: g(p[i + 20]) },
      status: p[i + 21],
      played: p[i + 21] > 0
    };
  });
}

export function readCareerSections(payload) {
  const { standings } = findStandings(payload);
  const byIndex = new Map(standings.map((s) => [s.index, s]));
  const fixtures = findFixtures(payload, byIndex);
  return { standings, fixtures };
}

// Cross-check: each standing's W/D/L must equal the results of its played fixtures.
// Knockout ties can legitimately differ (extra time / penalties), so they are reported separately.
export function checkConsistency({ standings, fixtures }) {
  const agg = new Map();
  const add = (idx, k) => { const a = agg.get(idx) || { w: 0, d: 0, l: 0, n: 0 }; a[k]++; a.n++; agg.set(idx, a); };
  for (const f of fixtures) {
    if (!f.played || f.home.goals == null || f.away.goals == null) continue;
    if (f.home.goals > f.away.goals) { add(f.home.standingIndex, 'w'); add(f.away.standingIndex, 'l'); }
    else if (f.home.goals < f.away.goals) { add(f.home.standingIndex, 'l'); add(f.away.standingIndex, 'w'); }
    else { add(f.home.standingIndex, 'd'); add(f.away.standingIndex, 'd'); }
  }
  let match = 0; const mismatch = []; let noFixtures = 0; let empty = 0;
  for (const s of standings) {
    const w = s.home.w + s.away.w; const d = s.home.d + s.away.d; const l = s.home.l + s.away.l;
    const a = agg.get(s.index);
    if (!a) { if (w + d + l === 0) empty++; else noFixtures++; continue; }
    if (a.w === w && a.d === d && a.l === l) match++; else mismatch.push({ index: s.index, groupId: s.groupId, teamId: s.teamId, table: [w, d, l], fixtures: [a.w, a.d, a.l] });
  }
  return { match, mismatch: mismatch.length, mismatchSample: mismatch.slice(0, 5), standingsWithResultsButNoFixtures: noFixtures, emptyStandings: empty };
}
