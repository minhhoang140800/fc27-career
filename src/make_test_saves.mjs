// Creates 3 NEW test saves next to the user's latest career save (the original is only read).
import fs from 'node:fs';
import path from 'node:path';
const { readCareerSave, encodeCareerSave, decodeCareerSave, newSaveFileName } = await import('file:///D:/Career%20Deck/src/career-save.mjs');
const dir = path.join(process.env.LOCALAPPDATA, 'EA SPORTS FC 27', 'settings');
// Source: path given on the command line, else the newest real career save (never a CD TEST copy)
const candidates = fs.readdirSync(dir).filter((n) => /^CmMgrC/.test(n))
  .map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t)
  .filter(({ n }) => !/^CD TEST/.test(readCareerSave(path.join(dir, n)).name));
const latest = process.argv[2] ? path.basename(process.argv[2]) : candidates[0]?.n;
if (!latest) throw new Error('Không có save Career nguồn');
const src = process.argv[2] || path.join(dir, latest);
const d = readCareerSave(src);
console.log('source', latest, 'name', JSON.stringify(d.name), 'checksum', d.checksum.toString(16), 'payload', d.payload.length);
const pad = (s) => s.padEnd(d.name.length, ' ').slice(0, d.name.length);
const tests = [
  { label: pad('CD TEST0 rename'), build: () => { const b = Buffer.from(fs.readFileSync(src)); Buffer.from(pad('CD TEST0 rename'), 'latin1').copy(b, 18); return b; } },
  { label: pad('CD TEST1 recomp'), build: () => encodeCareerSave(d, { name: pad('CD TEST1 recomp') }) },
  { label: pad('CD TEST2 nocrc'), build: () => encodeCareerSave(d, { name: pad('CD TEST2 nocrc'), zeroChecksum: true }) }
];
const base = Date.now();
tests.forEach((t, i) => {
  const out = t.build();
  const back = decodeCareerSave(out); // self-check: decodes and payload is identical
  if (!back.payload.equals(d.payload)) throw new Error('roundtrip mismatch ' + t.label);
  const file = newSaveFileName('CmMgrC', new Date(base + i * 1000));
  const dest = path.join(dir, file);
  if (fs.existsSync(dest)) throw new Error('exists ' + dest);
  fs.writeFileSync(dest, out, { flag: 'wx' });
  console.log('wrote', file, JSON.stringify(t.label), out.length, 'bytes');
});
