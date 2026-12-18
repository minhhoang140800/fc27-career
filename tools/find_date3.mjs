// Context-aligned search: for every date-like u32 in B, find the same 12-byte context in A and compare values.
import fs from 'node:fs';
const A = fs.readFileSync('payload_A.bin'); const B = fs.readFileSync('payload_B.bin');
const valid = (d) => { const y = Math.floor(d / 10000), m = Math.floor(d / 100) % 100, x = d % 100; return y >= 2026 && y <= 2040 && m >= 1 && m <= 12 && x >= 1 && x <= new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const counts = (buf, d) => { const s = Buffer.alloc(4); s.writeUInt32LE(d); let n = 0, i = 0; while ((i = buf.indexOf(s, i)) >= 0) { n++; i++; } return n; };
for (const d of [20281120, 20281121, 20281122, 20281123, 20281124, 20281125, 20281126]) console.log(d, 'A', counts(A, d), 'B', counts(B, d));
const out = [];
for (let i = 16; i + 4 <= B.length; i++) {
  const b = B.readUInt32LE(i); if (b < 20281101 || b > 20281130) continue;
  const ctx = B.subarray(i - 12, i);
  if (ctx.every((x) => x === 0)) continue;
  // every occurrence of the context in A; keep the cell only when all matches agree
  const vals = new Set(); let j = -1; let first = -1;
  while ((j = A.indexOf(ctx, j + 1)) >= 0) { if (j + 16 > A.length) break; vals.add(A.readUInt32LE(j + 12)); if (first < 0) first = j; }
  if (vals.size !== 1) continue;
  const a = [...vals][0];
  if (a !== b && valid(a)) out.push({ i, j: first, a, b });
}
console.log('changed date cells (context aligned)', out.length);
for (const o of out.slice(0, 40)) console.log('B@' + o.i, 'A@' + o.j, o.a, '->', o.b, B.subarray(o.i - 16, o.i + 12).toString('hex'));
