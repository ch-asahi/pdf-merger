import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';

function titleCandidate(value) {
  const title = value?.trim() ?? '';
  return /^(?:\d+\s*[.)](?!\d)|chapter\b|(?:introduction|abstract)(?=$|[\s:：.—-])|(?:서론|초록)(?=$|[\s:：.—-]))/iu.test(title)
    ? '' : title;
}

export async function extractDocumentTitle(file, pageNumber = 1) {
  const base = import.meta.env && new URL(import.meta.env.BASE_URL, location.href);
  if (base && !GlobalWorkerOptions.workerSrc) {
    const { default: workerUrl } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
    GlobalWorkerOptions.workerSrc = workerUrl;
  }
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    ...(base && {
      cMapUrl: new URL('pdfjs/cmaps/', base).href,
      cMapPacked: true,
      standardFontDataUrl: new URL('pdfjs/standard_fonts/', base).href,
    }),
    useWasm: false,
    isEvalSupported: false,
    enableXfa: false,
    verbosity: 0,
  });
  try {
    const document = await task.promise;
    if (pageNumber === 1) {
      const outline = await document.getOutline();
      const bookmark = outline?.length === 1 && titleCandidate(outline[0].title);
      if (bookmark) return bookmark;
      const { info } = await document.getMetadata();
      const metadata = titleCandidate(info.Title);
      if (metadata && !/Microsoft Word\s*-|\.(?:docx|pdf)\b|_|\d+\s*\.{2,}\s*\d+/i.test(metadata)) return metadata;
    }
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
    return titleCandidate(lines.sort((left, right) => right.size - left.size)[0]?.text);
  } finally {
    await task.destroy();
  }
}
