/**
 * Non-personal test images for the staging photo-screening test (docs/profile-photo/VISION-AUTH.md, "Test fixtures").
 * No person, face, body, text, logo or real place: geometry and colour only, generated here so nothing is downloaded.
 *
 *   node scripts/photo-screening-fixtures.mjs [outdir]      (default: ./photo-screening-fixtures, outside the repo tree)
 *
 * What each file is for (expected answer on staging once screening is configured and uploads are resumed):
 *   pass-court.jpg       an abstract court: green field, white lines           → published
 *   pass-gradient.png    a two-colour gradient                                 → published
 *   pass-shapes.webp     flat circles and squares                              → published
 *   pass-large.jpg       4000 x 3000, to exercise the 640 px screening copy     → published
 *   refuse-not-image.jpg random bytes with a .jpg name                         → refused before any Vision call
 *   refuse-gif.gif       a valid GIF, POSTED DIRECTLY to the route               → refused before any Vision call
 *                        (chosen in the website or app it is first converted to a still JPEG, its first frame, and accepted)
 *
 * The refusal-by-SafeSearch path ("flagged") is NOT exercised with images: producing such a picture is neither needed
 * nor appropriate. It is covered deterministically by recorded answers in src/lib/playerPhoto/screening.test.ts.
 */
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2] ?? "photo-screening-fixtures");
await mkdir(out, { recursive: true });

const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);

const court = svg(1200, 900, `
  <rect width="1200" height="900" fill="#0f7a47"/>
  <rect x="150" y="100" width="900" height="700" fill="none" stroke="#ffffff" stroke-width="10"/>
  <line x1="600" y1="100" x2="600" y2="800" stroke="#ffffff" stroke-width="8"/>
  <line x1="150" y1="450" x2="1050" y2="450" stroke="#ffffff" stroke-width="6" stroke-dasharray="20 14"/>
  <rect x="380" y="100" width="440" height="700" fill="none" stroke="#ffffff" stroke-width="6"/>`);

const gradient = svg(800, 800, `
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e3f3ea"/><stop offset="1" stop-color="#0a5c36"/></linearGradient></defs>
  <rect width="800" height="800" fill="url(#g)"/>`);

const shapes = svg(900, 900, `
  <rect width="900" height="900" fill="#f6f6f4"/>
  <circle cx="260" cy="300" r="160" fill="#0f7a47"/>
  <rect x="480" y="160" width="280" height="280" fill="#8a6a1f"/>
  <circle cx="620" cy="650" r="120" fill="#121614"/>
  <rect x="140" y="560" width="220" height="220" fill="#e3f3ea" stroke="#0a5c36" stroke-width="10"/>`);

const files = {
  "pass-court.jpg": await sharp(court).jpeg({ quality: 85 }).toBuffer(),
  "pass-gradient.png": await sharp(gradient).png().toBuffer(),
  "pass-shapes.webp": await sharp(shapes).webp({ quality: 85 }).toBuffer(),
  "pass-large.jpg": await sharp(court).resize(4000, 3000).jpeg({ quality: 80 }).toBuffer(),
  "refuse-not-image.jpg": randomBytes(4096),
  "refuse-gif.gif": await sharp(shapes).resize(200, 200).gif().toBuffer(),
};

for (const [name, bytes] of Object.entries(files)) {
  await writeFile(join(out, name), bytes);
  console.log(`${name}\t${bytes.byteLength} bytes`);
}
console.log(`written to ${out}`);
