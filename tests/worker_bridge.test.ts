import test from 'node:test';
import assert from 'node:assert/strict';
import { engineBridge } from '../src/engine/EngineBridge';
import type { ProjectRecord } from '../src/types/project';

test('a cancelled job never retries a late request for main-thread decoding', async (t) => {
  const original = globalThis.Worker;
  const requests: Array<{ type: string; jobId: string }> = [];
  class Transport {
    onmessage?: (event: { data: unknown }) => void;
    postMessage(message: { type: string; jobId: string }) {
      requests.push(message);
      if (message.type === 'register') {
        queueMicrotask(() => {
          if (requests.filter((r) => r.type === 'register').length === 1) engineBridge.cancelJob(message.jobId);
          this.onmessage?.({ data: { jobId: message.jobId, type: 'error', error: 'NEEDS_MAIN_DECODE' } });
        });
      }
    }
    terminate() { /* No browser worker is started by this transport test. */ }
  }
  t.after(() => {
    engineBridge.terminate();
    if (original) globalThis.Worker = original;
    else Reflect.deleteProperty(globalThis, 'Worker');
  });
  globalThis.Worker = Transport as unknown as typeof Worker;
  await assert.rejects(engineBridge.registerProject({ frames: [] } as unknown as ProjectRecord), /JOB_CANCELLED/);
  assert.deepEqual(requests.map(({ type }) => type), ['register', 'cancel']);
  assert.equal(engineBridge.isBusy(), false);
});
