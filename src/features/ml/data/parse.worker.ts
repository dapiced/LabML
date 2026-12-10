/// <reference lib="webworker" />
/**
 * The ML worker: the dataset is parsed and the models are trained here, and
 * neither ever moves back to the main thread.
 *
 * V81: this file is the wiring. The state lives in `worker/state.ts` and each
 * request has a handler under `worker/handlers`, which a test can call.
 */
import { dispatch } from '@/features/ml/data/worker/handlers';
import { createState } from '@/features/ml/data/worker/state';
import type { WorkerRequest, WorkerResponse } from '@/features/ml/worker-protocol';

const state = createState();

function post(message: WorkerResponse) {
  self.postMessage(message);
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  void dispatch(event.data, state, post);
};
