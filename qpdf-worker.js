import { configure, decrypt, run } from '@arshad-shah/qpdf-wasm';
import wasmUrl from '@arshad-shah/qpdf-wasm/qpdf.wasm?url';

configure({ wasmUrl: new URL(wasmUrl, self.location.href).href });

self.onmessage = async ({ data: { bytes, password } }) => {
  try {
    if (password === undefined) {
      const { exitCode } = await run(['--is-encrypted', 'input.pdf'], { 'input.pdf': bytes });
      self.postMessage({ problem: exitCode === 0 ? 'encrypted' : 'damaged' });
      return;
    }
    const { bytes: decrypted } = await decrypt(bytes, password);
    self.postMessage({ decrypted }, [decrypted.buffer]);
  } catch (error) {
    self.postMessage({ problem: error.code === 'WRONG_PASSWORD' ? 'password' : 'unlock' });
  }
};
