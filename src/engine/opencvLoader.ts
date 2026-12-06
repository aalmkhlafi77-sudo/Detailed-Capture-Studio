// Singleton loader for OpenCV.js WebAssembly runtime in Web Workers, Browser, and Node.
import cvImport from '@techstark/opencv-js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cachedCv: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let loadingPromise: Promise<any> | null = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getOpenCV(): Promise<any> {
  if (cachedCv) return cachedCv;
  if (!loadingPromise) {
    loadingPromise = (async () => {
      // @techstark/opencv-js exports either a Promise/Thenable or a factory function depending on bundler context
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mod: any = cvImport as unknown;
      if (mod && typeof mod.then === 'function') {
        cachedCv = await mod;
      } else if (typeof mod === 'function') {
        cachedCv = await mod();
      } else if (mod && mod.default) {
        if (typeof mod.default.then === 'function') cachedCv = await mod.default;
        else if (typeof mod.default === 'function') cachedCv = await mod.default();
        else cachedCv = mod.default;
      } else {
        cachedCv = mod;
      }
      if (!cachedCv || typeof cachedCv.Mat !== 'function') {
        throw new Error('OpenCV WebAssembly runtime failed to initialize.');
      }
      return cachedCv;
    })();
  }
  return loadingPromise;
}
