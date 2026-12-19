import { Buffer } from 'node:buffer';

let stringsCache = null;
export async function loadStrings() {
  if (stringsCache) return stringsCache;
  // inside the app the package resolves normally; tools run from the source folder fall back to the app copy
  const kit = await import('eafc-db-kit');
  const { readTemplateDatabase } = kit;
  const db = await readTemplateDatabase({ version: 'FC 27', database: 'localization' });
  stringsCache = new Map(db.databases.flatMap(database => database.tables)
    .filter(table => /^LanguageStrings[12]$/.test(table.name))
    .flatMap(table => table.records.map(row => [row.stringid, row.sourcetext])));
  for(const [key,value] of [...stringsCache])if(!stringsCache.has(key.toLowerCase()))stringsCache.set(key.toLowerCase(),value);
  return stringsCache;
}

const u32 = (p, i) => p.readUInt32LE(i);
const hex = (p, start, end) => p.subarray(start, end).toString('hex');
const validDate = n => {
  const year = Math.floor(n / 10000);
  const month = Math.floor(n / 100) % 100;
  const day = n % 100;
  return year >= 1900 && year <= 2100 && month >= 1 && month <= 12 &&
    day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
};

function section(p, start, end) {
  const tag = name => Buffer.concat([Buffer.from([4, 0, 0, 0]), Buffer.from(name)]);
  const a = p.indexOf(tag(start));
  const b = a < 0 ? -1 : p.indexOf(tag(end), a + 8);
  return b < 0 ? Buffer.alloc(0) : p.subarray(a, b);
}

function keys(p, pattern) {
  return [...p.toString('latin1').matchAll(pattern)].flatMap(m => {
    const start = m.index - 4;
    const end = m.index + m[0].length;
    return start >= 0 && u32(p, start) === m[0].length ? [{ key: m[0], start, end }] : [];
  });
}

// Parameter vector: 01, count:u32, then count * (01, value:u32, type:u8, 01 FF).
// Codes 09/0A occur with actual player IDs; 0F/10 occur with team IDs.
// Other type codes are retained verbatim until their enum is known.
function parameters(p, start) {
  if (start + 5 > p.length || p[start] !== 1) return null;
  const count = u32(p, start + 1);
  const end = start + 5 + count * 8;
  if (count > 100 || end > p.length) return null;
  const params = [];
  for (let i = start + 5; i < end; i += 8) {
    if (p[i] !== 1 || p[i + 6] !== 1 || p[i + 7] !== 255) return null;
    const id = u32(p, i + 1);
    const code = p[i + 5];
    if ((code === 9 || code === 10) && id > 0 && id <= 300000) params.push({ type: 'player', id });
    else if ((code === 15 || code === 16) && id > 0) params.push({ type: 'team', id });
    else params.push({ raw: hex(p, i, i + 8) });
  }
  return { params, end };
}

function render(strings, key, params) {
  const source = strings.get(key) ?? key;
  return source.replace(/%(\d+)s/g, (placeholder, number) => {
    const value = params[Number(number) - 1];
    if (value?.type) return String(value.id);
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    return placeholder;
  });
}

// mlme: each email ends with two calendar dates, FF FF, u32 message id.
// Saga wrapper keys and Transit targets surround the actual subject/body.
function readEmails(p, strings) {
  const found = keys(p, /(?:IWL_)?CM_[A-Za-z0-9_]+/gi);
  const result = [];
  let start = 0;
  for (let i = 0; i + 14 <= p.length; i++) {
    if (p[i + 8] !== 255 || p[i + 9] !== 255) continue;
    const date = u32(p, i);
    if (!validDate(date) || !validDate(u32(p, i + 4))) continue;
    const id = u32(p, i + 10);
    const record = found.filter(k => k.start >= start && k.end <= i &&
      !/Saga_Special_String|Transit_/i.test(k.key));
    const subject = record.find(k => /subject|_title$/i.test(k.key));
    const body = subject && record.find(k => k.start > subject.start);
    if (!body) continue;
    const subjectParams = parameters(p, subject.end)?.params ?? [];
    const params = parameters(p, body.end)?.params ?? [];
    result.push({ id, date, subjectKey: subject.key, bodyKey: body.key,
      subject: render(strings, subject.key, subjectParams), body: render(strings, body.key, params),
      params, subjectParams, raw: hex(p, body.end, i), trailingDate: u32(p, i + 4) });
    start = i + 14;
    i += 13;
  }
  return result;
}

// mcos: count:u32 followed by first id; subsequent ids have a preceding
// date:u32. Main post header after id is 01 01 01 01, 5 opaque bytes, 01 01.
// Custom comments and news/stat keys are embedded inside the parent post.
function readSocial(p, strings) {
  const found = keys(p, /[A-Za-z][A-Za-z0-9_]+/g);
  const heads = found.filter(k => k.start >= 19 &&
    p.subarray(k.start - 11, k.start - 7).equals(Buffer.from([1, 1, 1, 1])) &&
    p[k.start - 2] === 1 && p[k.start - 1] === 1 &&
    (k.start === 29 || validDate(u32(p, k.start - 19))));
  // Secondary indexed metadata: FF, post id, 01, opaque u32,
  // 01, count:u32, then repeated 01, length:u32, name, value:u32.
  const metadata = new Map();
  for (const k of found.filter(x => /^(?:PlayerId_\d+|TeamId_\d+|KitIdTeam_\d+|CompetitionId|ManagerId_\d+|InjuryLength|InjuryName)$/.test(x.key))) {
    const i = k.start - 16;
    if (i < 0 || p[i] !== 255 || p[i + 5] !== 1 || p[i + 10] !== 1) continue;
    const count = u32(p, i + 11);
    if (count > 30 || count < 1) continue;
    const named = {};
    let pos = i + 15;
    for (let n = 0; n < count; n++) {
      if (pos + 5 > p.length || p[pos] !== 1) break;
      const size = u32(p, pos + 1);
      const end = pos + 5 + size;
      if (size < 1 || size > 100 || end + 4 > p.length) break;
      named[p.toString('ascii', pos + 5, end)] = u32(p, end);
      pos = end + 4;
    }
    if (Object.keys(named).length === count) metadata.set(u32(p, i + 1), named);
  }
  return heads.map((k, index) => {
    const id = u32(p, k.start - 15);
    const day = u32(p, k.start - 19);
    const date = validDate(day) ? day : null;
    const end = index + 1 < heads.length ? heads[index + 1].start - 19 : p.length;
    const parsed = parameters(p, k.end);
    const params = parsed?.params ?? [];
    const embedded = found.filter(x => x.start >= k.end && x.end < end &&
      /^CM_(?:SM_CUSTOMCOMMENT|News)_/i.test(x.key));
    const comments = embedded.map(x => {
      const values = parameters(p, x.end)?.params ?? [];
      return { key: x.key, text: render(strings, x.key, values), params: values };
    });
    const namedParams = metadata.get(id) ?? {};
    const namedIds = pattern => Object.entries(namedParams).filter(([name]) => pattern.test(name)).map(([, value]) => value);
    return { id, date, key: k.key, text: render(strings, k.key, params), params,
      playerIds: [...new Set([...params.filter(x => x.type === 'player').map(x => x.id), ...namedIds(/^PlayerId_/)])],
      teamIds: [...new Set([...params.filter(x => x.type === 'team').map(x => x.id), ...namedIds(/^TeamId_/)])],
      namedParams, comments, raw: hex(p, k.end, end) };
  });
}

// mvlp: each dated entry has 01 01, u32 event code, 4 zero bytes,
// 01 01 00 00 00, u32 player reference, role:u8, date:u32, flag, 01 01.
// role 1 is a stored reply; pending messages contain short/long answer pairs.
function readChats(p, strings) {
  const found = keys(p, /CM_(?:Chat|UE)_[A-Za-z0-9_]+/g);
  const result = [];
  let current;
  let event;
  let groupPlayer = null;
  for (const k of found) {
    const i = k.start - 27;
    const dated = i >= 0 && p[i] === 1 && p[i + 1] === 1 &&
      p.subarray(i + 6, i + 10).equals(Buffer.alloc(4)) &&
      p.subarray(i + 10, i + 15).equals(Buffer.from([1, 1, 0, 0, 0])) &&
      validDate(u32(p, i + 20));
    const params = parameters(p, k.end)?.params ?? [];
    const answer = { key: k.key, text: render(strings, k.key, params), params };
    if (dated) {
      const role = p[i + 19];
      // A group starts with 01, player id, 01, number of dated entries.
      if (i >= 10 && p[i - 10] === 1 && p[i - 5] === 1 &&
          u32(p, i - 9) > 0 && u32(p, i - 9) <= 300000 &&
          u32(p, i - 4) > 0 && u32(p, i - 4) <= 100) {
        groupPlayer = u32(p, i - 9);
        current = undefined;
      }
      const playerId = groupPlayer ?? (u32(p, i + 15) || null);
      const date = u32(p, i + 20);
      const code = u32(p, i + 2);
      if (role === 1) {
        if (current && event === code && current.playerId === (playerId || null)) {
          current.answers.push(answer);
          current.chosen = k.key;
        }
        continue;
      }
      if (role !== 0) continue;
      current = { id: result.length + 1, date, playerId: playerId || null,
        messageKey: k.key, message: answer.text, answers: [], params,
        raw: hex(p, i, k.start) };
      event = code;
      result.push(current);
    } else if (current && /_Answer_(?:Short|Long)_\d+$/i.test(k.key)) {
      current.answers.push(answer);
    }
  }
  return result;
}

export function readCareerMessages(payload, { strings = new Map() } = {}) {
  const p = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  return {
    emails: readEmails(section(p, 'mlme', 'mtif'), strings),
    social: readSocial(section(p, 'mcos', 'momp'), strings),
    chats: readChats(section(p, 'mvlp', 'mrdp'), strings)
  };
}
