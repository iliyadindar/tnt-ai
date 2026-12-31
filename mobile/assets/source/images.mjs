// Draws the app icon, the Android adaptive layers and the splash pictures into assets/images.
// Run from mobile/ after changing the drawing, with CHROME set to any Chromium-based browser:
//   CHROME="/path/to/chrome" node assets/source/images.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const SIZE = 1024;
const light = { ground: '#E9EDF0', ink: '#17202A', red: '#C9281C', blue: '#1F4FD1' };
const dark = { ground: '#202830', ink: '#F3F6F8', red: '#FF7D6E', blue: '#8FB0FF' };

/** Two wires into a button. `from` is where the wires start: above the picture they run off its top edge. */
const drawing = ({ red, blue, ink, glyph }, from) => `
  <g fill="none" stroke-width="84" stroke-linecap="round">
    <path stroke="${red}" d="M212 ${from}V440C212 610 310 668 512 668"/>
    <path stroke="${blue}" d="M812 ${from}V440C812 610 714 668 512 668"/>
  </g>
  <circle cx="512" cy="668" r="216" fill="${ink}"/>
  <g fill="none" stroke="${glyph}" stroke-width="30" stroke-linecap="round">
    <path stroke-width="84" d="M512 596V652"/>
    <path d="M430 652a82 82 0 0 0 164 0M512 734V780"/>
  </g>`;

const scaled = (art, by) => `<g transform="translate(512 512) scale(${by}) translate(-512 -${by < 0.6 ? 484 : 512})">${art}</g>`;
/** Android shows the middle two thirds of an adaptive layer, in a shape the phone picks. */
const layer = (art) => scaled(art, 0.6);

const white = { red: '#fff', blue: '#fff', ink: '#fff', glyph: '#000' };
const pictures = {
  icon: `<rect width="1024" height="1024" fill="${light.ground}"/>${drawing({ ...light, glyph: light.ground }, -100)}`,
  'adaptive-icon': layer(drawing({ ...light, glyph: light.ground }, -400)),
  // Only its transparency counts, so the glyph has to be a hole.
  'monochrome-icon': `<mask id="m">${layer(drawing(white, -400))}</mask><rect width="1024" height="1024" fill="#fff" mask="url(#m)"/>`,
  splash: scaled(drawing({ ...light, glyph: light.ground }, 150), 0.55),
  'splash-dark': scaled(drawing({ ...dark, glyph: dark.ground }, 150), 0.55),
};

const browser = process.env.CHROME;
if (!browser) throw new Error('Set CHROME to the path of a Chromium-based browser.');
const work = mkdtempSync(join(tmpdir(), 'tnt-images-'));
for (const [name, art] of Object.entries(pictures)) {
  const page = join(work, `${name}.html`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 1024 1024">${art}</svg>`;
  // Through a canvas, because a screenshot is as large as the window happens to be, not as large as asked for.
  writeFileSync(page, `<body><script>
    const image = new Image();
    image.onload = () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: ${SIZE}, height: ${SIZE} });
      canvas.getContext('2d').drawImage(image, 0, 0);
      document.body.textContent = '[' + canvas.toDataURL('image/png').split(',')[1] + ']';
    };
    image.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(svg)});
  </script>`);
  const dom = execFileSync(browser, ['--headless', '--virtual-time-budget=5000', `--user-data-dir=${join(work, 'profile')}`, '--dump-dom', pathToFileURL(page).href], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1e8 });
  const png = dom.match(/\[([A-Za-z0-9+/=]{100,})\]/);
  if (!png) throw new Error(`The browser drew nothing for ${name}.`);
  writeFileSync(join('assets/images', `${name}.png`), Buffer.from(png[1], 'base64'));
}
rmSync(work, { recursive: true, force: true, maxRetries: 5 });
