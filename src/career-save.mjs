// FC 27 career save codec (CmMgrC* / CmMgrL*): FBCHUNKS header + one zstd frame.
// Layout found on real FC 27 saves:
//   0..        "FBCHUNKS", save name at byte 18 (null padded, < byte 118), section directory, ...
//   z-16       UInt64 LE uncompressed payload size
//   z-8        UInt64 LE compressed size
//   z          zstd frame (magic 28 B5 2F FD), then an 8-byte trailer (always 00 01 00 FD 0D 39 10 02 so far),
//              then zero padding to a fixed file size
//   1142       UInt32 save checksum (algorithm unknown, differs per save). Verified in game (2026-12-18):
//              a rewritten save loads when this is 0, and is rejected when the old value is kept.
// The payload holds two T3DB databases (career + main) and the career-mode sections
// (fixtures, standings, player stats ...) in the same record layouts as FC 26.
import fs from 'node:fs';
import zlib from 'node:zlib';

const MAGIC = Buffer.from('FBCHUNKS', 'latin1');
const ZSTD = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
export const NAME_OFFSET = 18;
export const NAME_END = 118;
export const CHECKSUM_OFFSET = 1142;

export function decodeCareerSave(bytes) {
  const b = Buffer.from(bytes);
  if (!b.subarray(0, 8).equals(MAGIC)) throw new Error('Không phải file save FBCHUNKS');
  const z = b.indexOf(ZSTD);
  if (z < 16) throw new Error('Không thấy khối nén zstd');
  const usize = Number(b.readBigUInt64LE(z - 16));
  const csize = Number(b.readBigUInt64LE(z - 8));
  if (z + csize > b.length) throw new Error('Kích thước nén không hợp lệ');
  const payload = zlib.zstdDecompressSync(b.subarray(z, z + csize));
  if (payload.length !== usize) throw new Error(`Giải nén sai kích thước (${payload.length} ≠ ${usize})`);
  return {
    header: b.subarray(0, z),
    payload,
    fileSize: b.length,
    trailer: Buffer.from(b.subarray(z + csize, z + csize + 8)),
    zstdOffset: z,
    name: b.subarray(NAME_OFFSET, NAME_END).toString('latin1').split('\0')[0],
    checksum: b.readUInt32LE(CHECKSUM_OFFSET)
  };
}

// Rebuild a save: same header (optionally renamed / checksum zeroed), recompressed payload,
// zero padding back to the original file size (the header records the total size).
export function encodeCareerSave(decoded, { name, zeroChecksum = true, level = 9 } = {}) {
  const header = Buffer.from(decoded.header);
  if (name != null) {
    // The fields after the name are not at fixed offsets, so only a same-length name is safe
    const n = Buffer.from(String(name), 'latin1');
    const origLen = Buffer.byteLength(decoded.name, 'latin1');
    if (n.length !== origLen) throw new Error(`Tên mới phải dài đúng ${origLen} ký tự`);
    n.copy(header, NAME_OFFSET);
  }
  if (zeroChecksum) header.writeUInt32LE(0, CHECKSUM_OFFSET);
  const comp = zlib.zstdCompressSync(decoded.payload, { params: { [zlib.constants.ZSTD_c_compressionLevel]: level } });
  const z = header.length;
  header.writeBigUInt64LE(BigInt(decoded.payload.length), z - 16);
  header.writeBigUInt64LE(BigInt(comp.length), z - 8);
  const trailer = decoded.trailer || Buffer.alloc(0);
  const total = Math.max(decoded.fileSize, z + comp.length + trailer.length);
  const out = Buffer.alloc(total, 0);
  header.copy(out, 0);
  comp.copy(out, z);
  trailer.copy(out, z + comp.length);
  return out;
}

export function readCareerSave(path) {
  return decodeCareerSave(fs.readFileSync(path));
}

// New save file name in the game's pattern: CmMgrC + yyyyMMddHHmmssSSS (local time)
export function newSaveFileName(prefix = 'CmMgrC', date = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${prefix}${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}${p(date.getMilliseconds(), 3)}`;
}
