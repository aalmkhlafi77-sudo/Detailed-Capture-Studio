import { sigmaCells } from '../src/engine/quality';
function makeGray(W: number, H: number, seed: number): Float32Array {
  const g = new Float32Array(W * H);
  let s = seed;
  for (let i = 0; i < g.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; g[i] = (s / 0x7fffffff) * 255; }
  return g;
}
const W = 1600, H = 1200, gw = 40, gh = 30;
const gray = makeGray(W, H, 42);
sigmaCells(gray, W, H, gw, gh, 2.5); // warmup
const t0 = performance.now();
const N = 5;
for (let i = 0; i < N; i++) sigmaCells(gray, W, H, gw, gh, 2.5);
const t1 = performance.now();
console.log('SIGMA_MS_PER_CALL=' + ((t1 - t0) / N).toFixed(2));
