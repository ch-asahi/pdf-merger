import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { addOutlines } from './contents.js';
import { copyRange, readPdf } from './pdf.js';
import { remapNavigation } from './pdf-navigation.js';

async function inspect(data, check) {
  const task = getDocument({ data: new Uint8Array(data), verbosity: 0 });
  try {
    return await check(await task.promise);
  } finally {
    await task.destroy();
  }
}

async function destination(pdf, value) {
  const [ref, mode, ...coordinates] = typeof value === 'string' ? await pdf.getDestination(value) : value;
  return [await pdf.getPageIndex(ref), mode.name, ...coordinates];
}

async function readLinks(pdf, first = 0, count = pdf.numPages) {
  const links = [];
  for (let index = first; index < first + count; index++) {
    const page = await pdf.getPage(index + 1);
    for (const link of await page.getAnnotations()) {
      if (link.subtype !== 'Link') continue;
      assert(link.dest || link.url, 'Link annotation needs a resolvable destination or URL');
      links.push(link.dest ? await destination(pdf, link.dest) : link.url);
    }
  }
  return links;
}

async function readOutline(pdf, items) {
  return Promise.all(items.map(async item => ({
    title: item.title,
    target: await destination(pdf, item.dest),
    children: await readOutline(pdf, item.items),
  })));
}

function shifted(target, offset) {
  if (typeof target === 'string') return target;
  const [page, ...view] = target;
  return [page + offset, ...view];
}

function shiftedOutline(nodes, offset) {
  return nodes.map(({ title, target, children }) => ({
    title, target: shifted(target, offset), children: shiftedOutline(children, offset),
  }));
}

test('named and direct GoTo links follow copied pages across reordered ranges', async () => {
  const source = await PDFDocument.create();
  const first = source.addPage();
  const second = source.addPage();
  const { context } = source;
  const leaf = context.register(context.obj({
    Names: [PDFHexString.fromText('named'), context.obj({ D: [second.ref, 'XYZ', null, 420, null] })],
  }));
  source.catalog.set(context.obj('Names'), context.obj({ Dests: { Kids: [leaf] } }));
  for (const target of [
    { Dest: PDFString.of('named') },
    { A: context.register(context.obj({ S: 'GoTo', D: [second.ref, 'FitH', 111] })) },
  ]) {
    first.node.addAnnot(context.register(context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [15, 15, 120, 40], ...target,
    })));
  }

  const result = await PDFDocument.create();
  const ranges = [2, 1].map(start => ({ source, pages: copyRange(result, source, start, start) }));
  remapNavigation(result, ranges, false);
  await inspect(await result.save(), async pdf => {
    assert.deepEqual(await readLinks(pdf), [[0, 'XYZ', null, 420, null], [0, 'FitH', 111]]);
    assert.equal(await pdf.getOutline(), null);
  });
});

test('copied annotations and bookmarks keep web links without automatic or chained actions', async () => {
  const source = await PDFDocument.create();
  const page = source.addPage();
  const { context } = source;
  const blocked = context.obj({ S: 'JavaScript' });
  const uri = context.obj({ S: 'URI', URI: PDFString.of('https://example.com/'), Next: blocked });
  for (const [subtype, action] of [['Link', uri], ['Link', blocked], ['RichMedia', blocked]]) {
    page.node.addAnnot(context.register(context.obj({
      Type: 'Annot', Subtype: subtype, Rect: [15, 15, 120, 40], A: action, AA: { E: blocked },
    })));
  }
  page.node.set(PDFName.of('AA'), context.obj({ O: blocked }));
  addOutlines(source, [{ name: 'sample.pdf', title: 'Sample', start: 1 }]);
  const root = source.catalog.lookup(PDFName.of('Outlines'));
  const bookmark = root.lookup(PDFName.of('First'));
  bookmark.delete(PDFName.of('Dest'));
  bookmark.set(PDFName.of('A'), uri);

  const result = await PDFDocument.create();
  const entry = { name: 'sample.pdf', title: 'Merged sample', start: 1 };
  const pages = copyRange(result, source, 1, 1);
  const outlines = remapNavigation(result, [{ source, entry, pages }]);
  addOutlines(result, [entry], outlines);
  const reloaded = await readPdf(await result.save());
  const copied = reloaded.getPage(0).node;
  const annotations = copied.Annots();
  assert.equal(copied.has(PDFName.of('AA')), false);
  assert.equal(annotations.size(), 2);
  assert.equal(annotations.lookup(0).has(PDFName.of('AA')), false);
  assert.equal(annotations.lookup(0).lookup(PDFName.of('A')).has(PDFName.of('Next')), false);
  assert.equal(annotations.lookup(1).has(PDFName.of('A')), false);
  await inspect(await reloaded.save(), async pdf => {
    const [item] = await pdf.getOutline();
    assert.equal(item.items[0].url, 'https://example.com/');
  });
});

const fixture = process.env.LINKS_PDF;
test('01_링크와북마크.pdf preserves every link and original bookmark through merge and remerge',
  { skip: fixture ? false : 'Set LINKS_PDF to the supplied PDF path.' }, async () => {
    const bytes = await readFile(fixture);
    const expected = await inspect(bytes, async pdf => ({
      links: await readLinks(pdf),
      outline: await readOutline(pdf, await pdf.getOutline()),
    }));
    assert.equal(expected.links.filter(Array.isArray).length, 3);
    assert(expected.links.some(link => Array.isArray(link) && link[1] === 'XYZ' && link[3] === 441.8898));
    assert.equal(expected.outline.length, 5);
    assert.equal(expected.outline[2].children[0].title, '그림 2');

    const result = await PDFDocument.create();
    const sources = await Promise.all([readPdf(bytes), readPdf(bytes)]);
    const ranges = sources.map((source, index) => {
      const start = result.getPageCount() + 1;
      const pages = copyRange(result, source, 1, source.getPageCount());
      return { source, pages, entry: { name: `1-${index + 1}.pdf`, title: `파일 ${index + 1}`, start } };
    });
    // Inserting an extra page after remapping models prepending a generated contents page.
    const outlines = remapNavigation(result, ranges);
    result.insertPage(0);
    for (const { entry } of ranges) entry.start++;
    addOutlines(result, ranges.map(range => range.entry), outlines);
    const merged = await result.save();

    await inspect(merged, async pdf => {
      assert.deepEqual(await readLinks(pdf), [
        ...expected.links.map(link => shifted(link, 1)),
        ...expected.links.map(link => shifted(link, 6)),
      ]);
      const [group] = await pdf.getOutline();
      assert.equal(group.title, '1');
      for (const [index, item] of group.items.entries()) {
        assert.deepEqual(await readOutline(pdf, item.items), shiftedOutline(expected.outline, 1 + index * 5));
      }
    });

    const restored = await readPdf(new Uint8Array(merged));
    const again = await PDFDocument.create();
    const restoredRanges = [7, 2].map((start, index) => ({
      source: restored, pages: copyRange(again, restored, start, start + 4), restored: true, start,
      entry: { name: `file-${index}.pdf`, title: `다시 병합 ${index + 1}`, start: index * 5 + 1 },
    }));
    addOutlines(again, restoredRanges.map(range => range.entry), remapNavigation(again, restoredRanges));
    await inspect(await again.save(), async pdf => {
      const wrappers = await pdf.getOutline();
      assert.equal(wrappers.length, 2);
      assert.deepEqual(await readLinks(pdf), [...expected.links, ...expected.links.map(link => shifted(link, 5))]);
      for (const [index, item] of wrappers.entries()) {
        assert.deepEqual(await readOutline(pdf, item.items), shiftedOutline(expected.outline, index * 5));
      }
    });
  });
