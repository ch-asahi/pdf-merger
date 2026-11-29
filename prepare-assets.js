import { cp, mkdir } from 'node:fs/promises';

await mkdir('public/qpdf', { recursive: true });
await Promise.all([
  ...['cmaps', 'standard_fonts'].map(directory =>
    cp(`node_modules/pdfjs-dist/${directory}`, `public/pdfjs/${directory}`, { recursive: true })
  ),
  ...['LICENSE', 'THIRD_PARTY_LICENSES'].map(file =>
    cp(`node_modules/@arshad-shah/qpdf-wasm/${file}`, `public/qpdf/${file}`)
  ),
]);
