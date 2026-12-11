import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString } from 'pdf-lib';

const key = PDFName.of;
export const fileOutlineStart = key('LocalMergeFileStart');

function asText(value) {
  if (value instanceof PDFName || value instanceof PDFString || value instanceof PDFHexString) {
    return value.decodeText();
  }
}

function namedDestinations(source) {
  const names = new Map();
  const legacy = source.catalog.lookup(key('Dests'));
  if (legacy instanceof PDFDict) {
    for (const [name, value] of legacy.entries()) names.set(name.decodeText(), value);
  }

  const catalogNames = source.catalog.lookup(key('Names'));
  if (!(catalogNames instanceof PDFDict)) return names;
  const pending = [catalogNames.lookup(key('Dests'))];
  const visited = new Set();
  while (pending.length) {
    const node = pending.pop();
    if (!(node instanceof PDFDict) || visited.has(node)) continue;
    visited.add(node);
    const pairs = node.lookup(key('Names'));
    if (pairs instanceof PDFArray) {
      for (let index = 0; index + 1 < pairs.size(); index += 2) {
        const name = asText(pairs.lookup(index));
        if (name !== undefined) names.set(name, pairs.get(index + 1));
      }
    }
    const kids = node.lookup(key('Kids'));
    if (kids instanceof PDFArray) {
      for (const child of kids.asArray()) pending.push(source.context.lookup(child));
    }
  }
  return names;
}

function resolver(source, pageRefs) {
  const named = namedDestinations(source);
  const pages = source.getPages();
  return raw => {
    let value = source.context.lookup(raw);
    const name = asText(value);
    if (name !== undefined) value = source.context.lookup(named.get(name));
    if (value instanceof PDFDict) value = value.lookup(key('D'));
    if (!(value instanceof PDFArray) || value.size() < 2) return;

    const original = value.get(0);
    const ref = original instanceof PDFRef ? original : pages[value.lookup(0)?.asNumber?.()]?.ref;
    const target = pageRefs.get(ref);
    if (!target) return;
    return [target, ...value.asArray().slice(1).map(part => source.context.lookup(part))];
  };
}

function localDestination(dictionary) {
  if (dictionary.has(key('Dest'))) return { dictionary, field: key('Dest') };
  const action = dictionary.lookup(key('A'));
  if (action instanceof PDFDict && action.lookup(key('S')) === key('GoTo')) {
    return { dictionary: action, field: key('D') };
  }
}

const activeAnnotations = new Set(['RichMedia', 'Movie', 'Sound', 'Screen', '3D'].map(key));

function webLink(pdf, dictionary) {
  const action = dictionary.lookup(key('A'));
  if (!(action instanceof PDFDict) || action.lookup(key('S')) !== key('URI')) return;
  const uri = asText(action.lookup(key('URI')));
  if (!uri || /[\x00-\x20\x7f]/u.test(uri)) return;
  const url = URL.parse(uri);
  if (!url || !['https:', 'http:', 'mailto:'].includes(url.protocol)) return;
  const bytes = new TextEncoder().encode(/[^\x21-\x7e]/u.test(uri) ? url.href : uri);
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return pdf.context.obj({ S: 'URI', URI: PDFHexString.of(hex) });
}

function rewriteAnnotations(pdf, annotations, originals, resolve) {
  for (let index = annotations.size() - 1; index >= 0; index--) {
    const annotation = annotations.lookup(index);
    if (!(annotation instanceof PDFDict)) continue;
    const subtype = annotation.lookup(key('Subtype'));
    if (activeAnnotations.has(subtype)) {
      annotations.remove(index);
      continue;
    }
    const original = originals.lookup(index);
    if (!(original instanceof PDFDict)) continue;
    const uri = subtype === key('Link') && webLink(pdf, original);
    annotation.delete(key('AA'));
    annotation.delete(key('A'));
    const local = localDestination(original);
    if (local) {
      const destination = resolve(local.dictionary.get(local.field));
      if (destination) annotation.set(key('Dest'), pdf.context.obj(destination));
      else if (subtype === key('Link')) annotations.remove(index);
      else annotation.delete(key('Dest'));
    } else if (uri) {
      annotation.set(key('A'), uri);
    }
  }
}

function readOutline(pdf, source, resolve) {
  const outline = source.catalog.lookup(key('Outlines'));
  if (!(outline instanceof PDFDict)) return [];
  const visited = new Set();
  function readChildren(parent) {
    const items = [];
    let node = parent.lookup(key('First'));
    while (node instanceof PDFDict && !visited.has(node)) {
      visited.add(node);
      const children = readChildren(node);
      const title = asText(node.lookup(key('Title')));
      const local = localDestination(node);
      const dest = local && resolve(local.dictionary.get(local.field));
      const count = node.lookup(key('Count'));
      const marker = node.lookup(fileOutlineStart);
      const action = local ? undefined : webLink(pdf, node);
      if (title !== undefined && (dest || children.length || !local)) {
        items.push({
          title, dest, children, action,
          closed: count instanceof PDFNumber && count.asNumber() < 0,
          fileStart: marker instanceof PDFNumber ? marker.asNumber() : undefined,
        });
      }
      node = node.lookup(key('Next'));
    }
    return items;
  }
  return readChildren(outline);
}

export function remapNavigation(pdf, ranges, includeOriginal = true) {
  const bySource = new Map();
  for (const range of ranges) {
    if (!bySource.has(range.source)) bySource.set(range.source, []);
    bySource.get(range.source).push(range);
  }

  const outlines = new Map();
  for (const [source, sourceRanges] of bySource) {
    const refs = new Map();
    for (const { pages } of sourceRanges) {
      for (const { original, copied } of pages) refs.set(original.ref, copied.ref);
    }
    const resolve = resolver(source, refs);
    for (const { pages } of sourceRanges) {
      for (const { original, copied } of pages) {
        copied.node.delete(key('AA'));
        const annotations = original.node.Annots();
        const copiedAnnotations = copied.node.Annots();
        if (annotations && copiedAnnotations) rewriteAnnotations(pdf, copiedAnnotations, annotations, resolve);
      }
    }
    if (!includeOriginal) continue;
    const originalOutline = readOutline(pdf, source, resolve);
    for (const { entry, restored, start } of sourceRanges) {
      if (!restored) {
        outlines.set(entry, originalOutline);
        continue;
      }
      const pending = [...originalOutline];
      while (pending.length) {
        const node = pending.pop();
        if (node.fileStart === start) {
          outlines.set(entry, node.children);
          break;
        }
        if (node.fileStart === undefined) pending.push(...node.children);
      }
    }
  }
  return outlines;
}
