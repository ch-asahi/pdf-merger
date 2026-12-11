import { EncryptedPDFError } from 'pdf-lib';
import { readPdf } from './pdf.js';

export const pdfProblems = {
  encrypted: '암호가 걸린 PDF입니다',
  damaged: '파일이 손상되어 열 수 없습니다',
  format: 'PDF 파일이 아닙니다',
  password: '비밀번호가 올바르지 않습니다',
  unlock: '이 PDF의 잠금을 해제하지 못했습니다',
  timeout: '잠금 해제 시간이 초과되었습니다. 파일을 확인한 뒤 다시 시도해 주세요',
};

async function runQpdf(bytes, password) {
  const worker = new Worker(new URL('./qpdf-worker.js', import.meta.url), { type: 'module' });
  let timer;
  try {
    return await new Promise(resolve => {
      timer = setTimeout(() => resolve({ problem: 'timeout' }), 30_000);
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = event => {
        event.preventDefault();
        resolve({ problem: 'unlock' });
      };
      worker.postMessage({ bytes, password }, [bytes.buffer]);
    });
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
}

export async function openPdf(file, password) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) {
    return { problem: 'format' };
  }
  try {
    if (password === undefined) return { pdf: await readPdf(bytes), file };
    const { decrypted, problem } = await runQpdf(bytes, password);
    if (problem) return { problem };
    return { pdf: await readPdf(decrypted), file: new Blob([decrypted]) };
  } catch (error) {
    // pdf-lib's transpiled Error subclass loses its prototype in some runtimes.
    if (error instanceof EncryptedPDFError || error.message === new EncryptedPDFError().message) {
      return { problem: 'encrypted' };
    }
    // Encrypted object streams may fail before pdf-lib reaches the encryption flag.
    if (password === undefined) {
      const { problem } = await runQpdf(bytes);
      if (problem === 'encrypted') return { problem };
    }
    return { problem: 'damaged' };
  }
}
