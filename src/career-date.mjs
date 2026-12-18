// FC 27: the length-prefixed `mdlc` block contains four tagged u32 LE dates.
// 04 00 00 00 "mdlc" 01 (01 <u32 yyyyMMdd>) × 4 01 01
// The fourth date agrees with the actual in-game date in A, C and T,
// advances by one day in B, and is one day earlier in D14.
const marker = Buffer.from('040000006d646c6301', 'hex');
const encoding = 'u32le-yyyyMMdd';

function isValidDate(date) {
  if (!Number.isInteger(date)) return false;
  const year = Math.floor(date / 10000);
  const month = Math.floor(date / 100) % 100;
  const day = date % 100;
  return year >= 1900 && year <= 2100 && month >= 1 && month <= 12 &&
    day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function readTrueDate(payload) {
  const locations = [];
  let date;
  for (let start = payload.indexOf(marker); start !== -1;
    start = payload.indexOf(marker, start + marker.length)) {
    const firstTag = start + marker.length;
    const end = firstTag + 20;
    if (end + 2 > payload.length || payload[end] !== 1 || payload[end + 1] !== 1) continue;
    const tags = [firstTag, firstTag + 5, firstTag + 10, firstTag + 15];
    if (!tags.every(tag => payload[tag] === 1)) continue;

    const offset = tags[3] + 1;
    const value = payload.readUInt32LE(offset);
    if (!isValidDate(value)) throw new Error(`Invalid Career date at offset ${offset}: ${value}`);
    if (date !== undefined && date !== value) throw new Error('Conflicting Career dates in mdlc blocks');
    date = value;
    locations.push({ offset, encoding });
  }
  if (!locations.length) throw new Error('Career date block (mdlc) not found');
  return { date, locations };
}

// Mutates the supplied Buffer only. The earlier today/tomorrow calendar pairs
// are independent of the verified date: T changes them without moving this field.
export function writeTrueDate(payload, yyyyMMdd) {
  if (!isValidDate(yyyyMMdd)) throw new Error(`Invalid Career date: ${yyyyMMdd}`);
  const { locations } = readTrueDate(payload);
  for (const { offset } of locations) payload.writeUInt32LE(yyyyMMdd, offset);
  return locations.length;
}
