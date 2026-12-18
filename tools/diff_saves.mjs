// Diff decoded payloads of saves A, B, C: changed byte ranges grouped and mapped to TOC sections.
import fs from 'node:fs';
import path from 'node:path';
const m = await import('file:///D:/Career%20Deck/src/career-save.mjs');
const dir = path.join(process.env.LOCALAPPDATA, 'EA SPORTS FC 27', 'settings');
const files = { A: 'CmMgrC20261218085639180', B: 'CmMgrC20261218085810482', C: 'CmMgrC20261218090151513' };
const dec = {};
for (const [k, f] of Object.entries(files)) {
  dec[k] = m.readCareerSave(path.join(dir, f));
  fs.writeFileSync(`payload_${k}.bin`, dec[k].payload);
  console.log(k, f, 'payload', dec[k].payload.length);
}
// NOTE: approximate tool. The TOC scan below is loose (it can pick up header strings) and a changed range
// is attributed to the section of its first byte only. Use diff_tables.mjs / content searches for conclusions.
function toc(h) {
  const i = h.indexOf(Buffer.from('BNRY'), 1100);
  const out = [];
  for (let k = i + 12; k + 8 <= h.length - 16; k++) {
    const name = h.subarray(k, k + 4);
    if (![...name].every((c) => (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || (c >= 65 && c <= 90))) continue;
    const off = h.readUInt32LE(k + 4);
    if (off > 0 && off < 20e6) { out.push({ name: name.toString('latin1'), off }); k += 7; }
  }
  return out.sort((a, b) => a.off - b.off);
}
const T = toc(dec.B.header);
fs.writeFileSync('toc_B.json', JSON.stringify(T));
// payload offset of DB1 vs toc gsbd gives the base shift
const db1 = dec.B.payload.indexOf(Buffer.from([0x44, 0x42, 0x00, 0x08]));
const gsbd = T.find((t) => t.name === 'gsbd');
const shift = gsbd ? gsbd.off - db1 : 0;
console.log('toc entries', T.length, 'db1', db1, 'gsbd', gsbd?.off, 'shift', shift);
const sectionAt = (o) => { let s = null; for (const t of T) { if (t.off - shift <= o) s = t; else break; } return s ? `${s.name}(+${o - (s.off - shift)})` : '?'; };
function diff(a, b, label) {
  const n = Math.min(a.length, b.length);
  const ranges = [];
  if (a.length !== b.length) ranges.push([n, Math.max(a.length, b.length)]); // bytes added / removed at the end
  let i = 0;
  while (i < n) {
    if (a[i] === b[i]) { i++; continue; }
    let j = i; let last = i;
    while (j < n && j - last < 16) { if (a[j] !== b[j]) last = j; j++; }
    ranges.push([i, last + 1]); i = last + 1;
  }
  const bySec = new Map();
  for (const [s, e] of ranges) { const sec = sectionAt(s).split('(')[0]; const v = bySec.get(sec) || { ranges: 0, bytes: 0, first: s }; v.ranges++; v.bytes += e - s; bySec.set(sec, v); }
  console.log(`\n== ${label}: ${ranges.length} ranges, ${ranges.reduce((t, [s, e]) => t + e - s, 0)} bytes, sizes ${a.length}/${b.length}`);
  for (const [sec, v] of [...bySec.entries()].sort((x, y) => x[1].first - y[1].first)) console.log(sec.padEnd(6), 'ranges', String(v.ranges).padStart(5), 'bytes', String(v.bytes).padStart(7), 'first@', v.first);
  fs.writeFileSync(`ranges_${label}.json`, JSON.stringify(ranges.map(([s, e]) => ({ s, e, sec: sectionAt(s), a: a.subarray(s, Math.min(e, s + 48)).toString('hex'), b: b.subarray(s, Math.min(e, s + 48)).toString('hex') }))));
}
diff(dec.A.payload, dec.B.payload, 'A_B');
diff(dec.B.payload, dec.C.payload, 'B_C');
