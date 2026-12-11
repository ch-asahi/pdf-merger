import './style.css';
import { PDFDocument } from 'pdf-lib';
import {
  ordered, decodeText, readManifest, saveManifest, copyRange,
  loadFont, loadTextFont, textLines, paginateText, addText, combineText,
} from './pdf.js';
import { addContents, addOutlines, contentsTitle } from './contents.js';
import { remapNavigation } from './pdf-navigation.js';
import { openPdf, pdfProblems } from './pdf-input.js';

const byId = id => document.getElementById(id);
const list = byId('list');
const sort = byId('sort');
const titleMode = byId('title-mode');
const scriptMode = byId('script-mode');
const sentenceBreaks = byId('sentence-breaks');
const status = byId('status');
const errors = byId('errors');
const progress = byId('progress');
const output = byId('output');
const date = new Date();
const defaultName = `merged_${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
output.value = defaultName + '.pdf';

let items = [];
let nextId = 0;
let busy = false;
let dragId = null;
const fontRequests = new Map();
let measureFonts;
let automaticSort = 'natural';
const frame = () => new Promise(resolve => setTimeout(resolve, 0));
const mib = 1024 * 1024;
const passwordNotice = '본인이 소유하거나 잠금 해제 및 수정 권한을 보유한 문서에만 사용해 주세요. 저작권 침해 및 무단 보호조치 해제 목적의 사용을 금지합니다.';

function fontBytes(name) {
  if (fontRequests.has(name)) return fontRequests.get(name);
  const request = fetch(import.meta.env.BASE_URL + name)
    .then(response => {
      if (!response.ok) throw new Error('한글 글꼴을 불러오지 못했습니다.');
      return response.arrayBuffer();
    }).catch(error => {
      fontRequests.delete(name);
      throw error;
    });
  fontRequests.set(name, request);
  return request;
}

async function textFonts(pdf) {
  const names = ['NanumGothic-Regular.ttf', 'NotoSans-Regular.ttf', 'NotoSansSymbols-Regular.ttf'];
  const bytes = await Promise.all(names.map(fontBytes));
  return Promise.all(bytes.map(data => loadTextFont(pdf, data)));
}

function layoutText(item) {
  const [font, ...fallback] = measureFonts;
  const missing = [];
  item.pages = paginateText(textLines(item.text, font, {
    script: scriptMode.checked,
    preserveSentenceBreaks: sentenceBreaks.value === 'preserve',
    fallback,
    onMissing: character => missing.push(character),
  }));
  item.end = item.pages.length;
  item.missing = missing;
}

function report(name, error) {
  const message = document.createElement('li');
  const detail = error.userMessage || '파일을 읽거나 처리할 수 없습니다.';
  message.textContent = `${name} · ${detail}`;
  errors.append(message);
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function rowButton(text, label, onClick) {
  const button = element('button', text, 'compact');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.disabled = busy;
  button.addEventListener('click', onClick);
  return button;
}

function move(from, to) {
  if (busy || from === to || from < 0 || to < 0 || to >= items.length) return;
  const [item] = items.splice(from, 1);
  items.splice(to, 0, item);
  sort.value = 'manual';
  render();
}

function render() {
  list.replaceChildren();
  items.forEach((item, index) => {
    const row = element('li', '', 'file');
    row.dataset.id = item.id;
    const name = element('div', '', 'file-heading');
    const grip = element('span', '⠿', 'grip');
    grip.setAttribute('aria-hidden', 'true');
    grip.draggable = !busy;
    name.append(grip, element('strong', item.name));
    if (item.existing) name.append(element('span', '기존', 'badge'));
    if (item.problem) {
      row.classList.add('problem-file');
      const warning = element('div', `⚠ ${pdfProblems[item.problem]}`, 'file-warning');
      row.append(name, warning, rowButton('삭제', `${item.name} 삭제`, () => {
        items.splice(index, 1);
        render();
      }));
      if (['encrypted', 'password', 'unlock', 'timeout'].includes(item.problem)) {
        const form = element('form', '', 'password-form');
        const label = element('label', 'PDF 비밀번호', 'field');
        const input = element('input');
        input.type = 'password';
        form.autocomplete = 'off';
        input.autocomplete = 'off';
        input.disabled = busy;
        input.setAttribute('aria-label', `${item.name} 비밀번호`);
        const notice = element('p', passwordNotice, 'password-notice');
        notice.id = `password-notice-${item.id}`;
        input.setAttribute('aria-describedby', notice.id);
        label.append(input);
        const submit = element('button', '잠금 해제', 'compact');
        submit.disabled = busy;
        form.append(label, submit, notice);
        form.addEventListener('submit', event => {
          event.preventDefault();
          const password = input.value;
          input.value = '';
          void unlock(item, password);
        });
        row.append(form);
      }
      list.append(row);
      return;
    }
    name.append(element('span', `${item.end - item.start + 1}쪽`, 'page-count'));
    const label = element('label', '목차 이름', 'field title-field');
    const input = document.createElement('input');
    input.type = 'text';
    input.value = item.title;
    input.setAttribute('aria-label', `${item.name} 목차 이름`);
    input.disabled = busy;
    input.addEventListener('input', () => {
      item.title = input.value;
      item.edited = Boolean(input.value.trim());
    });
    input.addEventListener('change', () => {
      if (!item.edited) input.value = item.title = contentsTitle(item, titleMode.value);
    });
    label.append(input);
    const controls = element('div', '', 'row-actions');
    const up = rowButton('↑', `${item.name} 위로 이동`, () => move(index, index - 1));
    const down = rowButton('↓', `${item.name} 아래로 이동`, () => move(index, index + 1));
    up.disabled ||= index === 0;
    down.disabled ||= index === items.length - 1;
    controls.append(up, down, rowButton('삭제', `${item.name} 삭제`, () => {
      items.splice(index, 1);
      render();
    }));
    row.append(name, label, controls);
    list.append(row);
  });
  const pages = items.reduce((total, item) => total + (item.problem ? 0 : item.end - item.start + 1), 0);
  byId('summary').textContent = `${items.length}개 · 본문 ${pages}쪽`;
  byId('empty').hidden = items.length > 0;
  byId('merge-text').hidden = !items.length || items.some(item => item.text === undefined);
  for (const id of ['choose', 'restore', 'sort', 'title-mode', 'output', 'bookmarks', 'contents', 'merge', 'merge-text', 'script-mode']) {
    byId(id).disabled = busy || (id.startsWith('merge') && !items.length);
  }
  sentenceBreaks.disabled = busy || !scriptMode.checked;
  byId('original-bookmarks').disabled = busy || !byId('bookmarks').checked;
}

async function fillTitle(item) {
  if (item.edited || item.problem) return;
  const mode = titleMode.value;
  if (item.pdf && item.documentTitle === undefined && ['document', 'combined'].includes(mode)) {
    try {
      const { extractDocumentTitle } = await import('./document-title.js');
      item.documentTitle = await extractDocumentTitle(item.file, item.start);
    } catch {
      item.documentTitle = '';
    }
  }
  item.title = contentsTitle(item, mode);
}

async function pdfItems(file, existing, password) {
  const opened = await openPdf(file, password);
  if (opened.problem) return [{
    name: file.name, id: nextId++, file, source: file, existing, problem: opened.problem,
  }];
  const { pdf } = opened;
  const manifest = existing ? readManifest(pdf) : null;
  const entries = manifest || [{ name: file.name, start: 1, end: pdf.getPageCount() }];
  return Promise.all(entries.map(async entry => {
    const item = {
      name: entry.name, title: entry.title, start: entry.start, end: entry.end,
      id: nextId++, existing, pdf, file: opened.file, source: file,
      restored: Boolean(manifest), front: existing && !manifest,
    };
    item.edited = typeof entry.title === 'string' && Boolean(entry.title.trim());
    await fillTitle(item);
    return item;
  }));
}

async function unlock(item, password) {
  if (busy) return;
  busy = true;
  render();
  try {
    const replacements = await pdfItems(item.file, item.existing, password);
    replacements[0].id = item.id;
    const index = items.indexOf(item);
    items = items.slice(0, index).concat(replacements, items.slice(index + 1));
    if (!replacements[0].problem && sort.value !== 'manual') items = ordered(items, automaticSort);
    status.textContent = replacements[0].problem ? '' : `${item.name} 잠금을 해제했습니다.`;
  } catch (error) {
    report(item.name, error);
    item.problem = 'damaged';
  } finally {
    busy = false;
    render();
  }
}

async function addFiles(files, existing = false) {
  if (busy || !files.length) return;
  busy = true;
  errors.replaceChildren();
  status.textContent = '파일을 읽는 중…';
  render();
  const additions = [];
  const sources = new Set(items.map(item => item.source).filter(Boolean));
  let total = [...sources].reduce((size, file) => size + file.size, 0);
  for (const file of files) {
    const isPdf = /\.pdf$/i.test(file.name);
    const limit = isPdf ? 128 : 8;
    if (file.size > limit * mib || total + file.size > 256 * mib) {
      report(file.name, { userMessage: 'PDF는 파일당 128 MiB, TXT는 파일당 8 MiB, 전체는 256 MiB까지 추가할 수 있습니다.' });
      continue;
    }
    try {
      if (isPdf) {
        for (const item of await pdfItems(file, existing)) additions.push(item);
      } else if (!existing && /\.txt$/i.test(file.name)) {
        const text = decodeText(await file.arrayBuffer());
        measureFonts ??= await textFonts(await PDFDocument.create());
        const item = { id: nextId++, name: file.name, text, start: 1, source: file };
        layoutText(item);
        await fillTitle(item);
        additions.push(item);
      } else {
        throw { userMessage: 'PDF 또는 TXT 파일을 선택하세요.' };
      }
      total += file.size;
    } catch (error) {
      if (isPdf) {
        additions.push({ name: file.name, id: nextId++, problem: 'damaged' });
      } else report(file.name, error);
    }
    await frame();
  }
  if (additions.length) {
    items = ordered([...items, ...additions], automaticSort);
    sort.value = automaticSort;
  }
  busy = false;
  status.textContent = additions.length ? `${additions.length}개 항목을 추가했습니다.` : '추가된 파일이 없습니다.';
  render();
}

function download(bytes, extension, mime) {
  const requested = output.value.trim().replace(/\.(pdf|txt)$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  const filename = (requested.trim().replace(/\.+$/, '') || defaultName) + '.' + extension;
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function merge() {
  const ready = items.filter(item => !item.problem);
  const excluded = items.length - ready.length;
  if (excluded && !window.confirm(`문제 파일 ${excluded}개를 제외하고 병합합니다. 계속할까요?`)) return;
  busy = true;
  errors.replaceChildren();
  progress.hidden = false;
  progress.value = 0;
  status.textContent = 'PDF를 병합하는 중…';
  render();
  try {
    const pdf = await PDFDocument.create();
    let fonts;
    const entries = [];
    const ranges = [];
    const warnings = [];
    for (const [index, item] of ready.entries()) {
      const count = pdf.getPageCount();
      try {
        let pages;
        if (item.pdf) pages = copyRange(pdf, item.pdf, item.start, item.end);
        else {
          fonts ??= await textFonts(pdf);
          const [font, ...fallback] = fonts;
          addText(pdf, item.pages, font, fallback);
          if (item.missing.length) {
            warnings.push(`${item.name}: 표시하지 못한 글자 ${item.missing.length}개 (${[...new Set(item.missing)].join(', ')})`);
          }
        }
        const entry = {
          name: item.name, title: item.title.trim() ? item.title : contentsTitle(item, titleMode.value),
          start: count + 1, end: pdf.getPageCount(),
        };
        entries.push(entry);
        if (pages) ranges.push({ source: item.pdf, pages, entry, restored: item.restored, start: item.start });
      } catch (error) {
        while (pdf.getPageCount() > count) pdf.removePage(pdf.getPageCount() - 1);
        report(item.name, error);
      }
      progress.value = Math.round(85 * (index + 1) / ready.length);
      await frame();
    }
    if (!entries.length) {
      status.textContent = '병합할 수 있는 파일이 없습니다.';
      return;
    }
    const bookmarks = byId('bookmarks').checked;
    const outlines = remapNavigation(pdf, ranges, bookmarks && byId('original-bookmarks').checked);
    let offset = 0;
    if (byId('contents').checked) {
      const font = await loadFont(pdf, await fontBytes('NotoSansKR.ttf'));
      offset = addContents(pdf, entries, font);
    }
    entries.forEach(entry => {
      entry.start += offset;
      entry.end += offset;
    });
    if (bookmarks) addOutlines(pdf, entries, outlines);
    saveManifest(pdf, entries, offset);
    progress.value = 95;
    await frame();
    download(await pdf.save(), 'pdf', 'application/pdf');
    for (const warning of warnings) errors.append(element('li', warning));
    progress.value = 100;
    status.textContent = `${entries.length}개 파일을 병합했습니다. 결과는 총 ${pdf.getPageCount()}쪽입니다.`;
  } catch (error) {
    report('병합 결과', error);
    status.textContent = 'PDF를 저장하지 못했습니다.';
  } finally {
    busy = false;
    render();
  }
}

for (const [button, input, existing] of [['choose', 'files', false], ['restore', 'existing', true]]) {
  byId(button).addEventListener('click', () => byId(input).click());
  byId(input).addEventListener('change', event => {
    const files = [...event.target.files];
    event.target.value = '';
    void addFiles(files, existing);
  });
}

const drop = byId('drop');
window.addEventListener('dragover', event => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
});
window.addEventListener('drop', event => {
  if (event.dataTransfer.files.length) event.preventDefault();
});
drop.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
  drop.classList.toggle('active', !busy);
});
drop.addEventListener('dragleave', event => {
  if (!drop.contains(event.relatedTarget)) drop.classList.remove('active');
});
drop.addEventListener('drop', event => {
  drop.classList.remove('active');
  void addFiles([...event.dataTransfer.files]);
});
list.addEventListener('dragstart', event => {
  if (!event.target.matches('.grip') || busy) return;
  dragId = Number(event.target.closest('.file').dataset.id);
  event.dataTransfer.setData('text/plain', String(dragId));
  event.dataTransfer.effectAllowed = 'move';
});
list.addEventListener('dragover', event => {
  if (dragId === null) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  const row = event.target.closest('.file');
  list.querySelector('.target')?.classList.remove('target');
  row?.classList.add('target');
});
list.addEventListener('drop', event => {
  const row = event.target.closest('.file');
  if (dragId === null || !row) return;
  event.preventDefault();
  move(items.findIndex(item => item.id === dragId), items.findIndex(item => item.id === Number(row.dataset.id)));
  dragId = null;
});
document.addEventListener('dragend', () => {
  dragId = null;
  list.querySelector('.target')?.classList.remove('target');
});
sort.addEventListener('change', () => {
  automaticSort = sort.value;
  items = ordered(items, automaticSort);
  render();
});
titleMode.addEventListener('change', async () => {
  busy = true;
  status.textContent = '목차 이름을 생성하는 중…';
  render();
  for (const item of items) await fillTitle(item);
  busy = false;
  status.textContent = '자동 목차 이름을 갱신했습니다.';
  render();
});
byId('merge').addEventListener('click', merge);
byId('bookmarks').addEventListener('change', () => {
  byId('original-bookmarks').disabled = !byId('bookmarks').checked;
});
for (const control of [scriptMode, sentenceBreaks]) {
  control.addEventListener('change', () => {
    for (const item of items) {
      if (item.text === undefined) continue;
      layoutText(item);
    }
    render();
  });
}
byId('merge-text').addEventListener('click', () => {
  download(combineText(items), 'txt', 'text/plain;charset=utf-8');
  status.textContent = `${items.length}개 파일을 TXT로 병합했습니다.`;
});
render();
