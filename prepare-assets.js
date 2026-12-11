import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const pdfLibRequire = createRequire(require.resolve('pdf-lib/package.json'));
const pdfJsDir = dirname(require.resolve('pdfjs-dist/package.json'));
const noticeDir = 'public/notices/generated';
const notices = [
  ['pdfjs-dist', pdfJsDir, 'LICENSE'],
  ['pdf-lib', dirname(require.resolve('pdf-lib/package.json')), 'LICENSE.md'],
  ['pdf-lib-standard-fonts', dirname(pdfLibRequire.resolve('@pdf-lib/standard-fonts/package.json')), 'LICENSE.md'],
  ['pdf-lib-upng', dirname(pdfLibRequire.resolve('@pdf-lib/upng/package.json')), 'LICENSE'],
  ['pako', dirname(pdfLibRequire.resolve('pako/package.json')), 'LICENSE'],
  ['tslib', dirname(pdfLibRequire.resolve('tslib')), 'LICENSE.txt'],
  ['vite', dirname(require.resolve('vite/package.json')), 'LICENSE.md'],
];

await Promise.all([
  mkdir('public/qpdf', { recursive: true }),
  mkdir(noticeDir, { recursive: true }),
]);
const codecDir = join(pdfJsDir, 'wasm');
const codecNotices = (await readdir(codecDir)).filter(file => file.startsWith('LICENSE_')).sort();
const codecText = await Promise.all(codecNotices.map(async file =>
  `=== ${file} ===\n${await readFile(join(codecDir, file), 'utf8')}`
));
await Promise.all([
  ...notices.map(([name, directory, file]) => cp(join(directory, file), join(noticeDir, `${name}-${file}`))),
  writeFile(join(noticeDir, 'pdfjs-codecs.txt'), codecText.join('\n\n')),
  ...['cmaps', 'standard_fonts'].map(directory =>
    cp(`node_modules/pdfjs-dist/${directory}`, `public/pdfjs/${directory}`, { recursive: true })
  ),
  ...['LICENSE', 'THIRD_PARTY_LICENSES'].map(file =>
    cp(`node_modules/@arshad-shah/qpdf-wasm/${file}`, `public/qpdf/${file}`)
  ),
]);
