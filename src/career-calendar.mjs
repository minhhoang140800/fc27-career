// Career calendar inside a decoded FC 27 save payload.
// Found by diffing saves one day apart (A 21/11 → B 22/11/2028): the calendar block stores four
// dates as  01 <u32 yyyyMMdd> 01 00000000  repeated, and the block appears twice:
//   d1, d2 = season dates (unchanged by a day advance), d3 = today, d4 = tomorrow (d3 + 1 day).
const isValid = (d) => {
  const y = Math.floor(d / 10000), m = Math.floor(d / 100) % 100, x = d % 100;
  return y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && x >= 1 && x <= new Date(Date.UTC(y, m, 0)).getUTCDate();
};
export const ymdToUtc = (d) => Date.UTC(Math.floor(d / 10000), Math.floor(d / 100) % 100 - 1, d % 100);
export const utcToYmd = (t) => { const x = new Date(t); return x.getUTCFullYear() * 10000 + (x.getUTCMonth() + 1) * 100 + x.getUTCDate(); };
export const addDays = (d, n) => utcToYmd(ymdToUtc(d) + n * 86400000);

// Offsets of every calendar block: [{ at, dates: [d1, d2, today, tomorrow], todayAt, tomorrowAt }]
export function findCalendarBlocks(p) {
  const out = [];
  const step = 10; // 01 + u32 date + 01 + u32 zero
  for (let i = 0; i + step * 4 <= p.length; i++) {
    if (p[i] !== 0x01) continue;
    const dates = [];
    let ok = true;
    for (let k = 0; k < 4 && ok; k++) {
      const o = i + k * step;
      if (p[o] !== 0x01 || p[o + 5] !== 0x01 || (k < 3 && p.readUInt32LE(o + 6) !== 0)) { ok = false; break; }
      const d = p.readUInt32LE(o + 1);
      // the two season dates can be 0 in some careers; today / tomorrow must be real dates
      if (k >= 2 ? !isValid(d) : (d !== 0 && !isValid(d))) ok = false; else dates.push(d);
    }
    if (!ok || addDays(dates[2], 1) !== dates[3]) continue;
    out.push({ at: i, dates, todayAt: i + 2 * step + 1, tomorrowAt: i + 3 * step + 1 });
    i += step * 4 - 1;
  }
  return out;
}

export function readCareerDate(p) {
  const blocks = findCalendarBlocks(p);
  if (!blocks.length) return null;
  const today = blocks[0].dates[2];
  const consistent = blocks.every((b) => b.dates[2] === today);
  return { today, tomorrow: blocks[0].dates[3], blocks: blocks.length, consistent, seasonDates: blocks[0].dates.slice(0, 2) };
}

// Move the calendar to `newToday` in place (all copies). Returns the number of blocks written.
export function writeCareerDate(p, newToday) {
  if (!isValid(newToday)) throw new Error('Ngày không hợp lệ: ' + newToday);
  const blocks = findCalendarBlocks(p);
  for (const b of blocks) {
    p.writeUInt32LE(newToday, b.todayAt);
    p.writeUInt32LE(addDays(newToday, 1), b.tomorrowAt);
  }
  return blocks.length;
}
