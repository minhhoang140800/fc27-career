// Table-level diff of the T3DB databases in saves A, B, C (decoded with eafc-db-kit).
import fs from 'node:fs';
import path from 'node:path';
const KIT = 'file:///C:/Users/Minh%20Hoang/.gemini/antigravity/scratch/fc-career-overlay/node_modules/eafc-db-kit/dist/index.js';
const { readEaFile } = await import(KIT);
const m = await import('file:///D:/Career%20Deck/src/career-save.mjs');
const dir = path.join(process.env.LOCALAPPDATA, 'EA SPORTS FC 27', 'settings');
const files = { A: 'CmMgrC20261218085639180', B: 'CmMgrC20261218085810482', C: 'CmMgrC20261218090151513' };
const snap = {};
for (const [k, f] of Object.entries(files)) {
  const d = m.readCareerSave(path.join(dir, f));
  fs.writeFileSync(`rebuilt_${k}`, Buffer.concat([d.header, d.payload]));
  const ea = await readEaFile(`rebuilt_${k}`, { version: 'FC 27', kind: 'career' });
  snap[k] = {};
  for (const [di, db] of (ea.databases || []).entries()) for (const t of db.tables || []) snap[k][`db${di}.${t.name}`] = t.records || [];
  console.log(k, Object.keys(snap[k]).length, 'tables');
}
fs.writeFileSync('tables_list.txt', Object.entries(snap.B).map(([n, r]) => `${n}\t${r.length}`).join('\n'));
function diff(x, y, label) {
  console.log(`\n==== ${label}`);
  for (const name of new Set([...Object.keys(snap[x]), ...Object.keys(snap[y])])) {
    const a = snap[x][name] || []; const b = snap[y][name] || [];
    const changes = [];
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const ra = a[i] || {}; const rb = b[i] || {};
      const keys = new Set([...Object.keys(ra), ...Object.keys(rb)]);
      const f = [];
      for (const key of keys) if (JSON.stringify(ra[key]) !== JSON.stringify(rb[key])) f.push(`${key}:${JSON.stringify(ra[key])}->${JSON.stringify(rb[key])}`);
      if (f.length) changes.push({ i, id: rb.playerid ?? rb.teamid ?? ra.playerid ?? ra.teamid, f });
    }
    if (a.length !== b.length || changes.length) {
      console.log(`${name}: rows ${a.length}->${b.length}, changed ${changes.length}`);
      for (const c of changes.slice(0, 6)) console.log('   #' + c.i, 'id', c.id, c.f.slice(0, 8).join(' | ').slice(0, 400));
    }
  }
}
diff('A', 'B', 'A -> B (advance)');
diff('B', 'C', 'B -> C (transfer Diao -> Porto)');
