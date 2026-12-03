// Render video/explainer.html frame by frame and encode public/explainer.mp4 + poster.
//   node video/record.mjs            full video (needs ffmpeg)
//   node video/record.mjs 3 6.5 20   stills at those seconds, into video/stills/
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const FPS = 30;

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
});
await page.goto('file://' + join(here, 'explainer.html'));
await page.evaluate(() => document.fonts.ready);
const stage = page.locator('#stage');
const at = (t) => page.evaluate((t) => window.render(t), t);

const stills = process.argv.slice(2).map(Number);
if (stills.length) {
  mkdirSync(join(here, 'stills'), { recursive: true });
  for (const t of stills) {
    await at(t);
    await stage.screenshot({ path: join(here, 'stills', `t${t}.png`) });
  }
} else {
  const dur = await page.evaluate(() => window.DURATION);
  const dir = join(here, 'frames');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  const n = Math.round(dur * FPS);
  for (let i = 0; i < n; i++) {
    await at(i / FPS);
    await stage.screenshot({ path: join(dir, `f${String(i).padStart(5, '0')}.png`) });
    if (i % 150 === 0) console.log(`frame ${i}/${n}`);
  }
  const pub = join(here, '..', 'public');
  mkdirSync(pub, { recursive: true });
  const input = [
    '-y',
    '-loglevel',
    'error',
    '-framerate',
    String(FPS),
    '-i',
    join(dir, 'f%05d.png'),
  ];
  execFileSync('ffmpeg', [
    ...input,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '24',
    '-preset',
    'slow',
    '-movflags',
    '+faststart',
    join(pub, 'explainer.mp4'),
  ]);
  await at(24.5);
  await stage.screenshot({ path: join(pub, 'explainer-poster.jpg'), type: 'jpeg', quality: 82 });
  rmSync(dir, { recursive: true, force: true });
  console.log('wrote public/explainer.mp4 and explainer-poster.jpg');
}
await browser.close();
