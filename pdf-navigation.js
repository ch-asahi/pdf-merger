import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFObjectCopier, PDFRef, PDFString } from 'pdf-lib';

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

function rewriteLinks(pdf, annotations, originals, resolve) {
  for (let index = annotations.size() - 1; index >= 0; index--) {
    const annotation = annotations.lookup(index);
    if (!(annotation instanceof PDFDict) || annotation.lookup(key('Subtype')) !== key('Link')) continue;
    const original = originals.lookup(index);
    if (!(original instanceof PDFDict)) continue;
    const local = localDestination(original);
    if (!local) continue;
    const destination = resolve(local.dictionary.get(local.field));
    if (destination) {
      const target = localDestination(annotation);
      target.dictionary.set(target.field, pdf.context.obj(destination));
    }
    else annotations.remove(index);
  }
}

function readOutline(pdf, source, resolve) {
  const outline = source.catalog.lookup(key('Outlines'));
  if (!(outline instanceof PDFDict)) return [];
  const visited = new Set();
  const copier = PDFObjectCopier.for(source.context, pdf.context);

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
      const action = local ? undefined : node.get(key('A'));
      if (title !== undefined && (dest || children.length || !local)) {
        items.push({
          title, dest, children, action: action && copier.copy(action),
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
        const annotations = original.node.Annots();
        const copiedAnnotations = copied.node.Annots();
        if (annotations && copiedAnnotations) rewriteLinks(pdf, copiedAnnotations, annotations, resolve);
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
