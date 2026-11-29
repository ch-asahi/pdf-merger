import { cp } from 'node:fs/promises';

await Promise.all(['cmaps', 'standard_fonts'].map(directory =>
  cp(`node_modules/pdfjs-dist/${directory}`, `public/pdfjs/${directory}`, { recursive: true })
));
