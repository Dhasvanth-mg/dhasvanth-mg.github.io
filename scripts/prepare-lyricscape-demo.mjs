// Prepares the Lyricscape demo songs from the repo's CC0 fixtures (Dhasvanth-mg/Lyricscape, public/demo).
// Usage: node scripts/prepare-lyricscape-demo.mjs <path-to-Lyricscape/public/demo>
// The WAV files are re-encoded to mono 96 kbps MP3 (about 600 KB each instead of 4.5 MB); lyrics and artwork are copied unchanged.
import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const lamejs = await import('@breezystack/lamejs');
const src = process.argv[2];
if (!src) throw new Error('Pass the path to Lyricscape/public/demo');
const out = path.resolve('demos/lyricscape/songs');
await mkdir(out, { recursive: true });
const catalog = JSON.parse(await readFile(path.join(src, 'catalog.json'), 'utf8'));
const songs = [];
for (const s of catalog) {
  const wav = await readFile(path.join(src, `${s.id}.wav`));
  if (wav.readUInt16LE(22) !== 1 || wav.readUInt16LE(34) !== 16) throw new Error('Expected 16-bit mono WAV');
  const sampleRate = wav.readUInt32LE(24);
  // find the data chunk
  let p = 12; let dataStart = 0; let dataLen = 0;
  while (p < wav.length) { const id = wav.toString('ascii', p, p + 4); const len = wav.readUInt32LE(p + 4); if (id === 'data') { dataStart = p + 8; dataLen = len; break; } p += 8 + len; }
  const samples = new Int16Array(wav.buffer.slice(wav.byteOffset + dataStart, wav.byteOffset + dataStart + dataLen));
  const enc = new lamejs.Mp3Encoder(1, sampleRate, 96);
  const chunks = [];
  for (let i = 0; i < samples.length; i += 1152) {
    const b = enc.encodeBuffer(samples.subarray(i, i + 1152));
    if (b.length) chunks.push(Buffer.from(b));
  }
  const tail = enc.flush(); if (tail.length) chunks.push(Buffer.from(tail));
  const mp3 = Buffer.concat(chunks);
  await writeFile(path.join(out, `${s.id}.mp3`), mp3);
  await copyFile(path.join(src, `${s.id}.lrc`), path.join(out, `${s.id}.lrc`));
  await copyFile(path.join(src, `${s.id}.svg`), path.join(out, `${s.id}.svg`));
  songs.push({ id: s.id, title: s.title, artist: s.artists.join(', '), album: s.album, durationMs: s.durationMs, bpm: s.bpm, palette: s.palette, beatTimesMs: s.beatTimesMs, license: s.license });
  console.log(s.id, (mp3.length / 1024).toFixed(0) + ' KB');
}
await writeFile(path.join(out, 'songs.json'), JSON.stringify(songs));
