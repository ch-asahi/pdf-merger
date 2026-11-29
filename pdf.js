import { PDFDocument, PDFDict, PDFHexString, PDFName, PDFObjectCopier, PDFPage } from 'pdf-lib';

export const stem = name => name.replace(/\.(pdf|txt)$/i, '') || name;
export const numbers = name => (stem(name).match(/\d+/g) ?? []).map(BigInt);
const names = new Intl.Collator('ko', { sensitivity: 'base' });

export function ordered(items, mode) {
  return [...items].sort((a, b) => {
    if (Boolean(a.front) !== Boolean(b.front)) return a.front ? -1 : 1;
    if (mode === 'upload') return a.id - b.id;
    if (mode === 'natural') {
      const left = numbers(a.name);
      const right = numbers(b.name);
      if (Boolean(left.length) !== Boolean(right.length)) return left.length ? -1 : 1;
      for (let i = 0; i < Math.min(left.length, right.length); i++) {
        if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
      }
      if (left.length !== right.length) return left.length - right.length;
    }
    return names.compare(a.name, b.name) || a.id - b.id;
  });
}

export function decodeText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('euc-kr', { fatal: true }).decode(bytes);
  }
}

export const A4 = [595.28, 841.89];
export const margin = 48;
const size = 11;
const leading = 17;
export const linesPerPage = Math.floor((A4[1] - margin * 2) / leading);

export async function loadFont(document, bytes) {
  const { default: fontkit } = await import('@pdf-lib/fontkit');
  document.registerFontkit(fontkit);
  return document.embedFont(bytes);
}

export async function loadTextFont(document, bytes) {
  const { default: fontkit } = await import('@pdf-lib/fontkit');
  document.registerFontkit({
    create(data) {
      const font = fontkit.create(data);
      const createSubset = font.createSubset.bind(font);
      font.createSubset = () => {
        const subset = createSubset();
        const addGlyph = subset._addGlyph;
        // Fontkit can write a short loca table, whose offsets must be even.
        // Pad odd glyph lengths before the next glyph's offset is recorded.
        subset._addGlyph = function (glyphId) {
          const index = addGlyph.call(this, glyphId);
          if (this.offset % 2) {
            const glyph = this.glyf[index];
            const aligned = glyph.constructor.alloc(glyph.length + 1);
            aligned.set(glyph);
            this.glyf[index] = aligned;
            this.offset++;
          }
          return index;
        };
        return subset;
      };
      return font;
    },
  });
  return document.embedFont(bytes, { subset: true });
}

const fontMetrics = new WeakMap();

function metrics(font, size) {
  if (!fontMetrics.has(font)) fontMetrics.set(font, { supported: new Set(font.getCharacterSet()), sizes: new Map() });
  const { supported, sizes } = fontMetrics.get(font);
  if (!sizes.has(size)) sizes.set(size, new Map());
  return { supported, widths: sizes.get(size) };
}

function glyphFont(fonts, character, size) {
  const code = character.codePointAt(0);
  return fonts.find(font => metrics(font, size).supported.has(code));
}

export function wrapText(text, font, size, width, { fallback = [], onMissing } = {}) {
  const fonts = [font, ...fallback];
  const lines = [];
  for (const paragraph of text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
    let line = '';
    let used = 0;
    for (const character of paragraph) {
      const selected = glyphFont(fonts, character, size);
      if (!selected) onMissing?.(character);
      const glyph = selected ? character : '□';
      const { widths } = metrics(selected ?? font, size);
      if (!widths.has(glyph)) widths.set(glyph, (selected ?? font).widthOfTextAtSize(glyph, size));
      const advance = widths.get(glyph);
      if (line && used + advance > width) {
        lines.push(line);
        line = '';
        used = 0;
      }
      line += glyph;
      used += advance;
    }
    lines.push(line);
  }
  return lines;
}

export function textLines(text, font, { script = false, preserveSentenceBreaks = true, ...options } = {}) {
  const width = A4[0] - margin * 2 - 1;
  if (!script) return wrapText(text, font, size, width, options);

  const normalized = text.replace(/\r\n?/g, '\n');
  const paragraphs = normalized.split(/\n[^\S\n]*\n(?:[^\S\n]*\n)*/);
  const cleaned = paragraphs.map(paragraph => {
    const lines = paragraph.split('\n').map(line => line.trim()).filter(Boolean);
    return lines.reduce((result, line, index) => {
      if (!index) return line;
      const separator = preserveSentenceBreaks && /[.?。？]$/.test(lines[index - 1]) ? '\n' : ' ';
      return result + separator + line;
    }, '');
  });
  return wrapText(cleaned.join('\n\n'), font, size, width, options);
}

export function paginateText(lines) {
  const pages = [];
  for (let start = 0; start < lines.length;) {
    const remaining = lines.length - start;
    const count = remaining <= linesPerPage + 2 ? remaining : linesPerPage;
    pages.push(lines.slice(start, start + count));
    start += count;
  }
  return pages;
}

export function addText(document, pages, font, fallback = []) {
  const fonts = [font, ...fallback];
  for (const lines of pages) {
    const page = document.addPage(A4);
    lines.forEach((line, index) => {
      const runs = [];
      for (const character of line) {
        const selected = glyphFont(fonts, character, size) ?? font;
        const last = runs.at(-1);
        if (last?.font === selected) last.text += character;
        else runs.push({ font: selected, text: character });
      }
      let x = margin;
      const y = A4[1] - margin - size - index * leading;
      for (const run of runs) {
        page.drawText(run.text, { x, y, size, font: run.font });
        x += run.font.widthOfTextAtSize(run.text, size);
      }
    });
  }
}

export async function readPdf(bytes) {
  const document = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
  if (!document.getPageCount()) throw new Error('페이지가 없는 PDF입니다.');
  return document;
}

export function combineText(items) {
  return items.map(item => `──── ${item.name} ────\n${item.text}`).join('\n\n');
}

const metadataName = PDFName.of('LocalMergeManifest');

export function saveManifest(document, entries, contentsPages = 0) {
  const info = document.context.lookup(document.context.trailerInfo.Info, PDFDict);
  info.set(metadataName, PDFHexString.fromText(JSON.stringify({ version: 1, contentsPages, entries })));
}

export function readManifest(document) {
  const info = document.context.lookupMaybe(document.context.trailerInfo.Info, PDFDict);
  const value = info?.lookupMaybe(metadataName, PDFHexString);
  if (!value) return null;
  const { version, contentsPages, entries } = JSON.parse(value.decodeText());
  if (version !== 1 || !Number.isInteger(contentsPages) || contentsPages < 0 ||
      !Array.isArray(entries) || !entries.length) throw new Error('저장된 파일 목록을 읽을 수 없습니다.');
  let previous = contentsPages;
  for (const { name, start, end, title } of entries) {
    if (typeof name !== 'string' || !name.trim() || start !== previous + 1 ||
        !Number.isInteger(end) || end < start || end > document.getPageCount() ||
        (title !== undefined && typeof title !== 'string')) {
      throw new Error('저장된 페이지 범위가 올바르지 않습니다.');
    }
    previous = end;
  }
  if (previous !== document.getPageCount()) throw new Error('저장된 페이지 범위가 PDF와 일치하지 않습니다.');
  return entries;
}

const copySessions = new WeakMap();

export function copyRange(target, source, start, end) {
  if (!copySessions.has(target)) copySessions.set(target, new WeakMap());
  const sessions = copySessions.get(target);
  if (!sessions.has(source)) sessions.set(source, PDFObjectCopier.for(source.context, target.context));
  const copier = sessions.get(source);
  try {
    const pages = source.getPages().slice(start - 1, end).map(page => {
      const node = copier.copy(page.node);
      return { original: page, copied: PDFPage.of(node, target.context.register(node), target) };
    });
    pages.forEach(({ copied }) => target.addPage(copied));
    return pages;
  } catch (error) {
    sessions.delete(source);
    throw error;
  }
}
