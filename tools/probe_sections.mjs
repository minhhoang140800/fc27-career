// Decode fixtures + standings from an FC 27 save payload by scanning for the FC 26 record layouts.
import fs from 'node:fs';
const { readCareerSave } = await import('file:///D:/Career%20Deck/src/career-save.mjs');
const d = readCareerSave(process.argv[2]);
const p = d.payload;

// Longest run of records of `size` bytes starting with `lead` (2 bytes), each with a sequential u16 index
function bestRun(size, lead, check) {
  let best = { start: -1, count: 0 };
  for (let s = 0; s + size < p.length; s++) {
    if (p[s] !== lead[0] || p[s + 1] !== lead[1]) continue;
    let n = 0; let i = s;
    while (i + size <= p.length && p[i] === lead[0] && p[i + 1] === lead[1] && check(i, n)) { n++; i += size; }
    if (n > best.count) best = { start: s, count: n };
    if (n > 50) s = i - 1;
  }
  return best;
}
// Standings: FF 01, u16 index (1-based sequential), u16 group, i32 team, u8 slot, 5+5 u8, u8 pts, u8 reserved
const st = bestRun(23, [0xff, 0x01], (i, n) => n === 0 || p.readUInt16LE(i + 2) === p.readUInt16LE(i + 2 - 23) + 1);
console.log('standings run', st);
const standings = [];
for (let k = 0; k < st.count; k++) {
  const i = st.start + k * 23;
  standings.push({ index: p.readUInt16LE(i + 2), group: p.readUInt16LE(i + 4), team: p.readInt32LE(i + 6), slot: p[i + 10],
    home: [...p.subarray(i + 11, i + 16)], away: [...p.subarray(i + 16, i + 21)], pts: p[i + 21] });
}
const bySlot = new Map(standings.map((s) => [s.index, s]));
// Fixtures: FF 01, u16 index, u16 comp, u8 round, u32 date, u16 time, u16 home slot, u8 hg, u8 hp, u16 away slot, u8 ag, u8 ap, u8 status
const fx = bestRun(22, [0xff, 0x01], (i) => { const dt = p.readUInt32LE(i + 7); return dt > 20200101 && dt < 20991231; });
console.log('fixtures run', fx);
const fixtures = [];
for (let k = 0; k < fx.count; k++) {
  const i = fx.start + k * 22;
  const g = (v) => (v === 0xff ? null : v);
  fixtures.push({ index: p.readUInt16LE(i + 2), comp: p.readUInt16LE(i + 4), round: p[i + 6], date: p.readUInt32LE(i + 7), time: p.readUInt16LE(i + 11),
    home: bySlot.get(p.readUInt16LE(i + 13))?.team, hg: g(p[i + 15]), away: bySlot.get(p.readUInt16LE(i + 17))?.team, ag: g(p[i + 19]), status: p[i + 21], hslot: p.readUInt16LE(i + 13), aslot: p.readUInt16LE(i + 17) });
}
const rm = fixtures.filter((f) => f.home === 243 || f.away === 243).sort((a, b) => a.date - b.date);
console.log('Real Madrid fixtures', rm.length);
for (const f of rm) console.log(f.date, f.time, 'comp', f.comp, f.home, f.hg ?? '-', ':', f.ag ?? '-', f.away, 'status', f.status);
// consistency: per standing slot, fixtures sum == standings totals
let ok = 0, bad = 0;
const agg = new Map();
for (const f of fixtures) if (f.status) {
  const h = agg.get(f.hslot) || { w: 0, d: 0, l: 0 }; const a = agg.get(f.aslot) || { w: 0, d: 0, l: 0 };
  if (f.hg > f.ag) { h.w++; a.l++; } else if (f.hg < f.ag) { h.l++; a.w++; } else { h.d++; a.d++; }
  agg.set(f.hslot, h); agg.set(f.aslot, a);
}
for (const s of standings) { const a = agg.get(s.index); if (!a) continue; const w = s.home[0] + s.away[0], dd = s.home[1] + s.away[1], l = s.home[2] + s.away[2]; if (a.w === w && a.d === dd && a.l === l) ok++; else bad++; }
console.log('standings consistent', ok, 'mismatch', bad);
const rmSt = standings.filter((s) => s.team === 243);
console.log('RM standings', JSON.stringify(rmSt));
