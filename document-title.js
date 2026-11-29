import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

export async function firstPageTitle(file, pageNumber = 1) {
  const base = new URL(import.meta.env.BASE_URL, location.href);
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: new URL('pdfjs/cmaps/', base).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('pdfjs/standard_fonts/', base).href,
    useWasm: false,
    isEvalSupported: false,
  });
  try {
    const document = await task.promise;
    const page = await document.getPage(pageNumber);
    const { items } = await page.getTextContent();
    const lines = [];
    let current;
    for (const item of items) {
      if (!('str' in item)) continue;
      const [a, b, c, d, x, y] = item.transform;
      const fontSize = Math.hypot(c, d);
      const baseline = Math.hypot(a, b) ? (-b * x + a * y) / Math.hypot(a, b) : y;
      if (item.str.trim()) {
        if (!current || Math.abs(current.baseline - baseline) > Math.max(2, fontSize * 0.22)) {
          current = { baseline, size: fontSize, text: '' };
          lines.push(current);
        }
        current.text += (current.text && !current.text.endsWith(' ') ? ' ' : '') + item.str;
        current.size = Math.max(current.size, fontSize);
      }
      if (item.hasEOL) current = undefined;
    }
    return lines.sort((left, right) => right.size - left.size)[0]?.text.trim() || '';
  } finally {
    await task.destroy();
  }
}
