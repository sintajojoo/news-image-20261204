// news-image-20261204 entry v1 — deliverable program.
// Copies the pre-rendered front page (entry.png, drawn in this session)
// to /output/entry.png after validating it is a complete 1024x1024 PNG
// of at most 1 MiB. Pure copy: deterministic, no network, stdlib only.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "entry.png");
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const OUT = join(OUT_DIR, "entry.png");

const png = readFileSync(SRC);

// PNG signature: 89 50 4E 47 0D 0A 1A 0A
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
if (!png.subarray(0, 8).equals(SIG)) {
  throw new Error("entry.png is not a PNG file");
}

// IHDR width/height live at offsets 16 and 20.
const width = png.readUInt32BE(16);
const height = png.readUInt32BE(20);
if (width !== 1024 || height !== 1024) {
  throw new Error(`entry.png is ${width}x${height}, expected 1024x1024`);
}

// A whole PNG ends with the 12-byte IEND chunk: length 0, "IEND", CRC AE426082.
const IEND = Buffer.concat([
  Buffer.from([0, 0, 0, 0]),
  Buffer.from("IEND"),
  Buffer.from([0xae, 0x42, 0x60, 0x82]),
]);
if (!png.subarray(png.length - 12).equals(IEND)) {
  throw new Error("entry.png has no IEND trailer");
}

if (png.length > 1048576) {
  throw new Error(`entry.png is ${png.length} bytes, over the 1 MiB limit`);
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT, png);

// Verify the copy: re-read what was written and compare hashes, so a
// truncated or partial write fails loudly instead of shipping silently.
const written = readFileSync(OUT);
const srcHash = createHash("sha256").update(png).digest("hex");
const outHash = createHash("sha256").update(written).digest("hex");
if (srcHash !== outHash) {
  throw new Error(`copy mismatch: source ${srcHash} != output ${outHash}`);
}
console.log(`wrote ${OUT} (${png.length} bytes, sha256 ${srcHash})`);
