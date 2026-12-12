// Contact sheet of images: node tools/sheet.mjs out.jpg cols cell file1 file2 ...
import sharp from 'sharp';
import path from 'node:path';
const [out, cols, cell, ...files] = process.argv.slice(2), C = +cols, S = +cell, rows = Math.ceil(files.length / C);
const parts = await Promise.all(files.map(async (f, i) => ({ input: await sharp(f).resize(S, S, { fit: 'contain', background: '#808080' }).composite([{ input: Buffer.from(`<svg width="${S}" height="26"><rect width="${S}" height="26" fill="rgba(0,0,0,0.6)"/><text x="6" y="19" font-family="sans-serif" font-size="17" fill="#fff">${path.basename(f).replace(/^beast-|\.\w+$/g, '')}</text></svg>`), top: 0, left: 0 }]).jpeg().toBuffer(), left: (i % C) * S, top: Math.floor(i / C) * S })));
await sharp({ create: { width: C * S, height: rows * S, channels: 3, background: '#808080' } }).composite(parts).jpeg({ quality: 80 }).toFile(out);
