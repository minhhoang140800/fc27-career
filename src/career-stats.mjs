// FC 27: 28,000 fixed 64-byte slots, verified in A, B, C, T and D14.
// The six-byte section prefix contains the slot count (0x6d60). The second
// byte of every slot is 01, including vacant slots with an all-zero key.
const SLOT_SIZE = 64;
const SLOT_COUNT = 28000;
const PREFIX = Buffer.from([1, 1, 1, 0x60, 0x6d, 0]);
const MATCH_START = 176;
const MATCH_STRIDE = 68;
const MATCH_COUNT = 5;

const fields = {
  teamId: [16, 18],
  playerId: [34, 19],
  competitionId: [53, 11],
  minutes: [64, 16],
  ratingTotal: [80, 16],
  goals: [104, 9],
  yellow: [113, 6],
  red: [119, 6],
  appearances: [125, 7],
  appearancesCopy: [132, 7],
  assists: [139, 8],
  motm: [147, 7],
  saves: [154, 8],
  goalsConceded: [162, 8],
  cleanSheets: [170, 6],
};

function readBits(buffer, start, width) {
  let value = 0;
  for (let bit = 0; bit < width; bit++) {
    const index = start + bit;
    value += ((buffer[index >> 3] >> (index & 7)) & 1) * 2 ** bit;
  }
  return value;
}

function writeBits(buffer, start, width, value) {
  if (!Number.isInteger(value) || value < 0 || value >= 2 ** width) {
    throw new RangeError(`Value ${value} does not fit in ${width} bits`);
  }
  for (let bit = 0; bit < width; bit++) {
    const index = start + bit;
    const mask = 1 << (index & 7);
    buffer[index >> 3] = (buffer[index >> 3] & ~mask) |
      (((value >> bit) & 1) ? mask : 0);
  }
}

function locateSlots(payload) {
  if (!Buffer.isBuffer(payload)) throw new TypeError('Expected a Buffer payload');
  let marker = payload.indexOf(PREFIX);
  while (marker !== -1) {
    const start = marker + PREFIX.length;
    const end = start + SLOT_COUNT * SLOT_SIZE;
    if (end <= payload.length) {
      let offset = start;
      while (offset < end && payload[offset + 1] === 1) offset += SLOT_SIZE;
      if (offset === end) return start;
    }
    marker = payload.indexOf(PREFIX, marker + 1);
  }
  throw new Error('FC 27 player statistics section not found');
}

function readField(slot, name) {
  return readBits(slot, ...fields[name]);
}

function writeField(slot, name, value) {
  writeBits(slot, ...fields[name], value);
}

function keyOf(playerId, teamId, competitionId) {
  return `${playerId}/${teamId}/${competitionId}`;
}

function isEmpty(slot) {
  return slot.readUIntLE(2, 6) === 0;
}

function* slots(payload) {
  const start = locateSlots(payload);
  for (let i = 0; i < SLOT_COUNT; i++) {
    const offset = start + i * SLOT_SIZE;
    yield { offset, slot: payload.subarray(offset, offset + SLOT_SIZE) };
  }
}

function readRecentMatches(slot) {
  // A/D14 verify chronological order (oldest first), 68-bit stride,
  // YYMMDD, minutes, rating, goals and position + 1. Zero date = vacant.
  return Array.from({ length: MATCH_COUNT }, (_, index) => {
    const start = MATCH_START + index * MATCH_STRIDE;
    const date = readBits(slot, start + 3, 20);
    return {
      date: date === 0 ? 0 : 20000000 + date,
      minutes: readBits(slot, start + 23, 7),
      rating: readBits(slot, start + 30, 7),
      goals: readBits(slot, start + 38, 3),
      position: readBits(slot, start + 52, 6) - 1,
    };
  });
}

function decodeSlot(slot, offset) {
  const result = { offset };
  for (const name of Object.keys(fields)) {
    if (name === 'appearancesCopy') continue;
    result[name] = readField(slot, name);
  }
  result.teamId--;
  result.playerId--;
  // The stored minutes counter increases by twice the actual minutes in A/D14.
  result.minutes /= 2;
  result.recentMatches = readRecentMatches(slot);
  return result;
}

export function readPlayerStats(payload) {
  const records = [];
  for (const { offset, slot } of slots(payload)) {
    if (!isEmpty(slot)) records.push(decodeSlot(slot, offset));
  }
  return records;
}

function checkedInteger(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function validateMatch(record) {
  checkedInteger(record.playerId, 'playerId', 0, 2 ** 19 - 2);
  checkedInteger(record.teamId, 'teamId', 0, 2 ** 18 - 2);
  checkedInteger(record.competitionId, 'competitionId', 0, 2 ** 11 - 1);
  checkedInteger(record.date, 'date', 20000101, 20991231);
  const year = Math.floor(record.date / 10000);
  const month = Math.floor(record.date / 100) % 100;
  const day = record.date % 100;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day) throw new RangeError('Invalid match date');
  checkedInteger(record.minutes, 'minutes', 0, 120);
  checkedInteger(record.rating, 'rating', 0, 100);
  checkedInteger(record.goals, 'goals', 0, 7);
  checkedInteger(record.assists, 'assists', 0, 255);
  checkedInteger(record.yellow, 'yellow', 0, 2);
  checkedInteger(record.red, 'red', 0, 1);
  if (![true, false, 0, 1].includes(record.cleanSheet)) {
    throw new RangeError('cleanSheet must be boolean or 0/1');
  }
  checkedInteger(record.position, 'position', 0, 62);
}

function appendRecentMatch(slot, record, vacant) {
  const previous = Buffer.from(slot);
  // Copy each entry into its preceding position. The fifth entry ends at
  // the slot boundary; bits 64-67 are absent there. First-entry flag bits
  // are slot-specific (2 or 6 on occupied slots in both saves).
  for (let index = 0; index < MATCH_COUNT - 1; index++) {
    const target = MATCH_START + index * MATCH_STRIDE;
    const source = target + MATCH_STRIDE;
    for (let bit = 0; bit < MATCH_STRIDE; bit++) {
      if (index === 0 && bit < 3) continue;
      const value = source + bit < SLOT_SIZE * 8
        ? readBits(previous, source + bit, 1) : 0;
      writeBits(slot, target + bit, 1, value);
    }
  }
  if (vacant) writeBits(slot, MATCH_START, 3, 2);
  const last = MATCH_START + (MATCH_COUNT - 1) * MATCH_STRIDE;
  slot.fill(0, last / 8);
  writeBits(slot, last + 3, 20, record.date - 20000000);
  writeBits(slot, last + 23, 7, record.minutes);
  writeBits(slot, last + 30, 7, record.rating);
  writeBits(slot, last + 38, 3, record.goals);
  // This secondary time field equals minutes + 1 in nearly all entries in
  // A/D14. Its exact meaning for unusual substitutions is unconfirmed.
  writeBits(slot, last + 45, 7, record.minutes + 1);
  writeBits(slot, last + 52, 6, record.position + 1);
}

function updateSlot(slot, record, vacant) {
  if (vacant) {
    writeField(slot, 'teamId', record.teamId + 1);
    writeField(slot, 'playerId', record.playerId + 1);
    writeField(slot, 'competitionId', record.competitionId);
  }
  const increments = {
    appearances: 1,
    appearancesCopy: 1,
    minutes: record.minutes * 2,
    ratingTotal: record.rating,
    goals: record.goals,
    assists: record.assists,
    yellow: record.yellow,
    red: record.red,
    cleanSheets: Number(record.cleanSheet),
  };
  // MOTM, saves and goals conceded are retained: the input has no values
  // for them. Assists/cards/clean sheets are only verified in season totals.
  for (const [name, increment] of Object.entries(increments)) {
    writeField(slot, name, readField(slot, name) + increment);
  }
  appendRecentMatch(slot, record, vacant);
}

// Updates the supplied Buffer in place and returns it. Stage all edits before
// committing so a failed validation, full section or overflow changes nothing.
export function addMatchStats(payload, records) {
  if (!Array.isArray(records)) throw new TypeError('Expected an array of match records');
  const occupied = new Map();
  const empty = [];
  for (const { offset, slot } of slots(payload)) {
    if (isEmpty(slot)) {
      empty.push(offset);
    } else {
      occupied.set(keyOf(readField(slot, 'playerId') - 1,
        readField(slot, 'teamId') - 1, readField(slot, 'competitionId')), offset);
    }
  }
  const staged = new Map();
  let nextEmpty = 0;
  for (const record of records) {
    validateMatch(record);
    const key = keyOf(record.playerId, record.teamId, record.competitionId);
    const vacant = !occupied.has(key);
    if (vacant) {
      if (nextEmpty === empty.length) throw new Error('No vacant player statistics slots');
      occupied.set(key, empty[nextEmpty++]);
    }
    const offset = occupied.get(key);
    const slot = staged.get(offset) ?? Buffer.from(payload.subarray(offset, offset + SLOT_SIZE));
    updateSlot(slot, record, vacant);
    staged.set(offset, slot);
  }
  for (const [offset, slot] of staged) slot.copy(payload, offset);
  return payload;
}
