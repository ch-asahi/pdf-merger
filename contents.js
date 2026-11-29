import { PDFHexString, PDFName, rgb } from 'pdf-lib';
import { A4, margin, stem, wrapText } from './pdf.js';
import { fileOutlineStart } from './pdf-navigation.js';

export function numberLabel(name) {
  const filename = stem(name);
  const structured = filename.match(/(?:\d+(?:\s*[-.]\s*\d+)+|(?:week|chapter|lesson)\s*\d+|\d+\s*(?:교시|주차|강|장|편))\.?/i);
  return structured?.[0] ?? filename.match(/\d+\.?/)?.[0] ?? '';
}

export function contentsTitle(item, mode) {
  const filename = stem(item.name);
  const number = numberLabel(item.name);
  const title = item.documentTitle || (/\.pdf$/i.test(item.name) ? filename.replace(/_+/g, ' ').trim() || filename : filename);
  if (mode === 'number') return number || filename;
  if (mode === 'document') return title;
  if (mode === 'combined') {
    const remainder = number && title.toLowerCase().startsWith(number.toLowerCase())
      ? title.slice(number.length).replace(/^[\s:-]+|^_(?!KO$)/gi, '') : title;
    return number && remainder ? `${number} - ${remainder}` : number || title;
  }
  return filename;
}

function destination(pdf, index) {
  return [pdf.getPage(index).ref, PDFName.of('Fit')];
}

function outlineTree(entries, originalOutlines) {
  const root = { children: [] };
  for (const entry of entries) {
    const label = numberLabel(entry.name);
    const levels = label.replace(/\.$/, '').split(/\s*-\s*/);
    let parent = root;
    for (let depth = 1; depth < levels.length; depth++) {
      const prefix = levels.slice(0, depth).join('-');
      let group = parent.children.at(-1);
      if (group?.group !== prefix) {
        group = { group: prefix, title: prefix, start: entry.start, children: [] };
        parent.children.push(group);
      }
      parent = group;
    }
    parent.children.push({
      title: entry.title, start: entry.start, file: true, children: originalOutlines.get(entry) ?? [],
    });
  }
  return root;
}

export function addOutlines(pdf, entries, originalOutlines = new Map()) {
  const context = pdf.context;
  const outline = context.obj({ Type: 'Outlines' });
  const rootRef = context.register(outline);

  function writeChildren(parent, parentRef, children, closed = false) {
    if (!children.length) return 0;
    const siblings = children.map(node => {
      const dictionary = context.obj({
        Title: PDFHexString.fromText(node.title),
        Parent: parentRef,
      });
      const dest = node.dest ?? (node.start === undefined ? undefined : destination(pdf, node.start - 1));
      if (dest) dictionary.set(PDFName.of('Dest'), context.obj(dest));
      if (node.action) dictionary.set(PDFName.of('A'), node.action);
      if (node.file) dictionary.set(fileOutlineStart, context.obj(node.start));
      return { node, dictionary, ref: context.register(dictionary) };
    });
    parent.set(PDFName.of('First'), siblings[0].ref);
    parent.set(PDFName.of('Last'), siblings.at(-1).ref);
    let count = siblings.length;
    siblings.forEach(({ node, dictionary, ref }, index) => {
      if (index > 0) dictionary.set(PDFName.of('Prev'), siblings[index - 1].ref);
      if (index + 1 < siblings.length) dictionary.set(PDFName.of('Next'), siblings[index + 1].ref);
      const descendants = writeChildren(dictionary, ref, node.children, node.closed);
      if (!node.closed) count += descendants;
    });
    parent.set(PDFName.of('Count'), context.obj(closed ? -count : count));
    return count;
  }

  writeChildren(outline, rootRef, outlineTree(entries, originalOutlines).children);
  pdf.catalog.set(PDFName.of('Outlines'), rootRef);
  pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}

export function addContents(pdf, entries, font) {
  const lineHeight = 17;
  const size = 11;
  const top = A4[1] - 115;
  const right = A4[0] - margin;
  const titleWidth = right - margin - 78;
  const sheets = [[]];
  let y = top;

  entries.forEach(entry => {
    const lines = wrapText(entry.title, font, size, titleWidth);
    if (y - lines.length * lineHeight < margin && y !== top) {
      sheets.push([]);
      y = top;
    }
    lines.forEach((line, index) => {
      if (y < margin) {
        sheets.push([]);
        y = top;
      }
      sheets.at(-1).push({ entry, line, y, last: index === lines.length - 1 });
      y -= lineHeight;
    });
    y -= 8;
  });

  const offset = sheets.length;
  const pages = sheets.map((_, index) => pdf.insertPage(index, A4));
  sheets.forEach((rows, index) => {
    const page = pages[index];
    const color = rgb(0.1, 0.16, 0.24);
    page.drawText(index ? '목차 (계속)' : '목차', { x: margin, y: A4[1] - 76, size: 27, font, color });
    page.drawLine({ start: { x: margin, y: top + 18 }, end: { x: right, y: top + 18 }, thickness: 0.6 });
    rows.forEach(({ entry, line, y, last }) => {
      page.drawText(line, { x: margin, y, size, font, color });
      if (last) {
        const number = String(entry.start + offset);
        const numberX = right - font.widthOfTextAtSize(number, size);
        const dotsX = margin + font.widthOfTextAtSize(line, size) + 9;
        const dotWidth = font.widthOfTextAtSize('.', size);
        const dots = Math.max(0, Math.floor((numberX - dotsX - 9) / dotWidth));
        page.drawText('.'.repeat(dots), { x: dotsX, y, font, size, color });
        page.drawText(number, { x: numberX, y, font, size, color });
      }
      const link = pdf.context.obj({
        Type: 'Annot', Subtype: 'Link', Rect: [margin, y - 4, right, y + 13],
        Border: [0, 0, 0], Dest: destination(pdf, entry.start + offset - 1),
      });
      page.node.addAnnot(pdf.context.register(link));
    });
  });
  return offset;
}
