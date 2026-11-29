import { EncryptedPDFError } from 'pdf-lib';
import { readPdf } from './pdf.js';

export const pdfProblems = {
  encrypted: '암호가 걸린 PDF입니다',
  damaged: '파일이 손상되어 열 수 없습니다',
  format: 'PDF 파일이 아닙니다',
  password: '비밀번호가 올바르지 않습니다',
};

export async function openPdf(file, password) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) {
    return { problem: 'format' };
  }
  try {
    if (password === undefined) return { pdf: await readPdf(bytes), file };
    const { configure, decrypt } = await import('@arshad-shah/qpdf-wasm');
    if (import.meta.env) {
      const { default: wasmUrl } = await import('@arshad-shah/qpdf-wasm/qpdf.wasm?url');
      configure({ wasmUrl });
    }
    const { bytes: decrypted } = await decrypt(bytes, password);
    return { pdf: await readPdf(decrypted), file: new Blob([decrypted]) };
  } catch (error) {
    // pdf-lib's transpiled Error subclass loses its prototype in some runtimes.
    if (error instanceof EncryptedPDFError || error.message === new EncryptedPDFError().message) {
      return { problem: 'encrypted' };
    }
    if (error.code === 'WRONG_PASSWORD') return { problem: 'password' };
    console.warn(file.name, error);
    return { problem: 'damaged' };
  }
}
