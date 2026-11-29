import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { A4, addText, decodeText, linesPerPage, loadTextFont, margin, paginateText, textLines } from './pdf.js';
import { addOutlines, contentsTitle } from './contents.js';

const fontBytes = await readFile(new URL('./public/NanumGothic-Regular.ttf', import.meta.url));

async function generate(text, options) {
  const pdf = await PDFDocument.create();
  const font = await loadTextFont(pdf, fontBytes);
  const pages = paginateText(textLines(text, font, options));
  addText(pdf, pages, font);
  return { pdf, pages };
}

async function inspect(pdf, check) {
  const task = getDocument({ data: await pdf.save(), verbosity: 0 });
  try {
    await check(await task.promise);
  } finally {
    await task.destroy();
  }
}

test('PDF.js extracts the original Hangul, spaces, numbers and punctuation', async () => {
  const original = '10나노 공정은 35% 빠릅니다. 한글 공백 0123456789?';
  const { pdf } = await generate(original);
  await inspect(pdf, async document => {
    const page = await document.getPage(1);
    const { items } = await page.getTextContent({ disableNormalization: true });
    assert.equal(items.map(item => item.str).join(''), original);
  });
});

test('PDF.js extracts 1교시_숫자와공백.txt with fallback symbols intact', async () => {
  const original = decodeText(await readFile(new URL('./fixtures/1교시_숫자와공백.txt', import.meta.url)));
  const pdf = await PDFDocument.create();
  const font = await loadTextFont(pdf, fontBytes);
  const fallback = await Promise.all(['NotoSans-Regular', 'NotoSansSymbols-Regular'].map(async name =>
    loadTextFont(pdf, await readFile(new URL(`./public/${name}.ttf`, import.meta.url)))
  ));
  const missing = [];
  const options = { fallback, onMissing: character => missing.push(character) };
  const lines = textLines(original, font, options);
  addText(pdf, paginateText(lines), font, fallback);
  assert.deepEqual(missing, []);
  assert.deepEqual(textLines('ΔμαβγλπσΩ℃①②③𐍈', font, options), ['ΔμαβγλπσΩ℃①②③□']);
  assert.deepEqual(missing, ['𐍈']);
  await inspect(pdf, async document => {
    const page = await document.getPage(1);
    const { items } = await page.getTextContent({ disableNormalization: true });
    const extracted = new Map();
    for (const { str, transform, width } of items) {
      const y = transform[5];
      extracted.set(y, (extracted.get(y) ?? '') + str);
      assert(transform[4] + width <= A4[0] - margin + 0.02);
    }
    assert.deepEqual([...extracted.values()].map(line => line.trim()).filter(Boolean),
      lines.map(line => line.trim().replace(/ {4}/g, ' ')).filter(Boolean));
    assert.equal(lines.join(''), original.replace(/\r?\n/g, '').replace(/\t/g, '    '));
  });
});

test('wrapped lines stay inside the right margin and preserve the original glyph sequence', async () => {
  const original = '한글공정10나노35%폭확인'.repeat(210);
  const { pdf, pages } = await generate(original);
  await inspect(pdf, async document => {
    assert.equal(document.numPages, pages.length);
    let extracted = '';
    for (let n = 1; n <= document.numPages; n++) {
      const page = await document.getPage(n);
      const { items } = await page.getTextContent({ disableNormalization: true });
      for (const { str, transform, width } of items) {
        if (!str) continue;
        assert(transform[4] + width <= A4[0] - margin + 0.02, `Page ${n}: ${str}`);
        extracted += str;
      }
    }
    assert.equal(extracted, original);
  });
});

test('script mode joins single newlines and can keep sentence endings', async () => {
  const original = '10나노\r\n공정입니다.\r\n얼마나 빠를까요?\r\n35%입니다.\r\n  \r\n다음 문단\r\n계속';
  const { pages: unchanged } = await generate(original);
  const { pages: preserved } = await generate(original, { script: true });
  const { pages: joined } = await generate(original, { script: true, preserveSentenceBreaks: false });
  assert.deepEqual(unchanged[0], original.split('\r\n'));
  assert.deepEqual(preserved[0], ['10나노 공정입니다.', '얼마나 빠를까요?', '35%입니다.', '', '다음 문단 계속']);
  assert.deepEqual(joined[0], ['10나노 공정입니다. 얼마나 빠를까요? 35%입니다.', '', '다음 문단 계속']);
});

test('one or two final lines use the previous page while three start a new page', async () => {
  for (const [count, lengths] of [
    [linesPerPage + 1, [linesPerPage + 1]],
    [linesPerPage + 2, [linesPerPage + 2]],
    [linesPerPage + 3, [linesPerPage, 3]],
    [linesPerPage * 2 + 2, [linesPerPage, linesPerPage + 2]],
  ]) {
    const { pdf, pages } = await generate(Array(count).fill('한 줄').join('\n'));
    assert.deepEqual(pages.map(page => page.length), lengths);
    assert.equal(pdf.getPageCount(), lengths.length);
  }
});

test('bookmarks retain filename punctuation and suffixes and use edited titles', async () => {
  const name = '01. 반도체_KO.txt';
  const generated = contentsTitle({ name }, 'filename');
  assert.equal(generated, '01. 반도체_KO');
  assert.equal(contentsTitle({ name }, 'number'), '01.');
  assert.equal(contentsTitle({ name }, 'combined'), '01. - 반도체_KO');
  const { pdf } = await generate('반도체');
  pdf.addPage();
  addOutlines(pdf, [{ name, title: generated, start: 1 }, {
    name: '02. 자료_KO.txt', title: '02. 직접 수정_KO', start: 2,
  }]);
  await inspect(pdf, async document => {
    assert.deepEqual((await document.getOutline()).map(item => item.title), ['01. 반도체_KO', '02. 직접 수정_KO']);
  });
});
