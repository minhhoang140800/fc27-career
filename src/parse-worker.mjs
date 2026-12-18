import { parentPort, workerData } from 'node:worker_threads';
import { parseFcFile } from './save-service.mjs';

try {
  const result = await parseFcFile(workerData.filePath, workerData.version || 'FC 27');
  parentPort.postMessage({ ok: true, data: result });
} catch (err) {
  parentPort.postMessage({ ok: false, error: err?.message || String(err) });
}
