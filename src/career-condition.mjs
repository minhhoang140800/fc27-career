import { Buffer } from 'node:buffer';

const tag = name => Buffer.concat([Buffer.from([4, 0, 0, 0]), Buffer.from(name)]);
const u32 = (p, i) => p.readUInt32LE(i);
const check = (condition, message) => {
  if (!condition) throw new Error('FC 27 condition: ' + message);
};

function section(payload, name, next) {
  const start = payload.indexOf(tag(name));
  const end = start < 0 ? -1 : payload.indexOf(tag(next), start + 8);
  check(start >= 0 && end > start, 'missing section ' + name);
  return { bytes: payload.subarray(start, end), start };
}

// mtif: sparse 20-byte records, then 13-byte injury history records,
// an empty vector and a roster vector. Fitness and injury share the first record.
function readFitness(payload) {
  const { bytes: p, start } = section(payload, 'mtif', 'mxif');
  check(p.length >= 20 && p[15] === 1, 'invalid fitness header');
  const count = u32(p, 16);
  const end = 20 + count * 20;
  check(end + 15 <= p.length && p[end] === 1, 'invalid fitness count');
  const records = new Map();
  for (let i = 20; i < end; i += 20) {
    const id = u32(p, i + 1);
    const fitness = p[i + 9];
    const severity = p[i + 10];
    check(p[i] === 1 && id > 0 && !records.has(id) &&
      u32(p, i + 5) === 0xffffffff && fitness <= 100 &&
      severity <= 3 && (severity === 0 ? p[i + 11] === 0 && p[i + 12] === 0 :
        p[i + 11] > 0 && p[i + 12] > 0), 'invalid fitness record');
    records.set(id, {
      fitness,
      fitnessOffset: start + i + 9,
      // Active injury type confirmed against named InjuryName events.
      // Remaining days and recovery date semantics are still uncertain.
      injury: severity ? { type: p[i + 12] } : null
    });
  }
  const historyCount = u32(p, end + 1);
  const tail = end + 5 + historyCount * 13;
  check(tail + 16 <= p.length && p[tail] === 1 && u32(p, tail + 1) === 0 &&
    p[tail + 5] === 1, 'invalid fitness trailer');
  const rosterCount = u32(p, tail + 6);
  const rosterEnd = tail + 10 + rosterCount * 4;
  check(rosterEnd + 6 === p.length, 'invalid fitness roster');
  const roster = new Set();
  for (let i = tail + 10; i < rosterEnd; i += 4) roster.add(u32(p, i));
  return { records, roster };
}

// mflp: team/player count, then 124-byte records with a variable
// 5-byte vector (usually 10 entries). First u32 after ID is a form candidate.
function readForm(payload) {
  const { bytes: p } = section(payload, 'mflp', 'mglp');
  check(p.length >= 34 && p[23] === 1, 'invalid form header');
  const count = u32(p, 24);
  const records = new Map();
  let i = 28;
  for (let n = 0; n < count; n++) {
    check(i + 57 <= p.length && p[i] === 1 && p[i + 10] === 1 &&
      p[i + 51] === 1, 'invalid form record');
    const id = u32(p, i + 1);
    const value = u32(p, i + 5);
    const items = u32(p, i + 52);
    const end = i + 74 + items * 5;
    check(id > 0 && !records.has(id) && value <= 100 && end <= p.length,
      'invalid form vector');
    records.set(id, value);
    i = end;
  }
  check(i + 6 === p.length, 'invalid form trailer');
  return records;
}

// mllp: 67-byte player record with a variable list of morale update messages.
// The aggregate integer between two float component scores is a morale candidate.
function readMorale(payload) {
  const { bytes: p } = section(payload, 'mllp', 'mrlp');
  check(p.length >= 24 && p[19] === 1, 'invalid morale header');
  const count = u32(p, 20);
  const records = new Map();
  let i = 24;
  for (let n = 0; n < count; n++) {
    check(i + 67 <= p.length && p[i] === 1 && p[i + 62] === 1,
      'invalid morale record');
    const id = u32(p, i + 1);
    const value = u32(p, i + 53);
    const updates = u32(p, i + 63);
    check(id > 0 && !records.has(id) && value <= 100, 'invalid morale value');
    records.set(id, value);
    i += 67;
    for (let j = 0; j < updates; j++) {
      check(i + 21 <= p.length && p[i] === 1, 'invalid morale update');
      const length = u32(p, i + 12);
      const end = i + 21 + length;
      check(end <= p.length && length > 0 &&
        p.toString('ascii', i + 16, i + 16 + length).startsWith('CM_Morale_Update_'),
        'invalid morale update text');
      i = end;
    }
  }
  return records;
}

/**
 * Explicit IDs may be any iterable of numbers. Without IDs, return the known
 * players in these sections. Unknown fields are null (confidence 'unknown').
 * A missing sparse fitness entry for a known player implies full fitness,
 * observed during D14/A/B recovery; this inference is marked separately.
 */
export function readCondition(payload, playerIds) {
  const p = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const { records, roster } = readFitness(p);
  const morale = readMorale(p);
  const form = readForm(p);
  const known = new Set([...roster, ...records.keys(), ...morale.keys(), ...form.keys()]);
  const result = new Map();
  for (const id of playerIds ?? known) {
    const record = records.get(id);
    const isKnown = known.has(id);
    result.set(id, {
      fitness: record?.fitness ?? (isKnown ? 100 : null),
      morale: morale.get(id) ?? null,
      form: form.get(id) ?? null,
      injury: record?.injury ?? null,
      confidence: {
        fitness: record ? 'high' : isKnown ? 'inferred' : 'unknown',
        morale: morale.has(id) ? 'medium' : 'unknown',
        form: form.has(id) ? 'medium' : 'unknown',
        injury: record ? 'high' : isKnown ? 'inferred' : 'unknown'
      }
    });
  }
  return result;
}

/**
 * Mutate an existing explicit fitness byte only. Return fields written and
 * skipped. Morale is derived from component scores; its write semantics are
 * unverified. A missing fitness record cannot safely be inserted in place.
 */
export function writeCondition(payload, playerId, { fitness, morale } = {}) {
  check(Buffer.isBuffer(payload), 'write requires a Buffer');
  if (fitness !== undefined) {
    check(Number.isInteger(fitness) && fitness >= 0 && fitness <= 100,
      'fitness must be an integer from 0 to 100');
  }
  if (morale !== undefined) {
    check(Number.isInteger(morale) && morale >= 0 && morale <= 100,
      'morale must be an integer from 0 to 100');
  }
  const { records } = readFitness(payload);
  const record = records.get(playerId);
  const written = [];
  const skipped = [];
  if (fitness !== undefined) {
    if (record) {
      payload[record.fitnessOffset] = fitness;
      written.push('fitness');
    } else skipped.push('fitness');
  }
  if (morale !== undefined) skipped.push('morale');
  return { written, skipped };
}
