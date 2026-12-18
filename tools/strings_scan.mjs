// List length-prefixed ASCII keys (u32 len + text) in the binary career sections, grouped by prefix and region.
import fs from 'node:fs';
const B = fs.readFileSync(process.argv[2] || 'payload_B.bin');
const A = fs.readFileSync('payload_A.bin');
const start = 7768143; // after the two databases
function scan(buf) {
  const out = [];
  for (let i = start; i + 8 < buf.length; i++) {
    const n = buf.readUInt32LE(i);
    if (n < 6 || n > 120 || i + 4 + n > buf.length) continue;
    const s = buf.subarray(i + 4, i + 4 + n);
    if (!/^[A-Za-z][A-Za-z0-9_]+$/.test(s.toString('latin1'))) continue;
    out.push({ at: i, key: s.toString('latin1') });
    i += 3 + n;
  }
  return out;
}
const sb = scan(B); const sa = scan(A);
const prefix = (k) => k.split('_').slice(0, 3).join('_');
const groups = new Map();
for (const s of sb) { const p = prefix(s.key); const g = groups.get(p) || { n: 0, first: s.at, last: s.at, ex: new Set() }; g.n++; g.last = s.at; if (g.ex.size < 4) g.ex.add(s.key); groups.set(p, g); }
const rows = [...groups.entries()].sort((a, b) => a[1].first - b[1].first).map(([p, g]) => `${String(g.first).padStart(9)}-${String(g.last).padStart(9)} ${String(g.n).padStart(5)}  ${p}  e.g. ${[...g.ex].join(', ')}`);
fs.writeFileSync('keys_B.txt', rows.join('\n'));
console.log('keys in B', sb.length, 'A', sa.length, 'groups', groups.size);
const setA = new Map(); for (const s of sa) setA.set(s.key, (setA.get(s.key) || 0) + 1);
const setB = new Map(); for (const s of sb) setB.set(s.key, (setB.get(s.key) || 0) + 1);
const added = [...setB.entries()].filter(([k, n]) => n > (setA.get(k) || 0)).map(([k, n]) => `${k} +${n - (setA.get(k) || 0)}`);
fs.writeFileSync('keys_added_A_B.txt', added.join('\n'));
console.log('keys added A->B', added.length);
