import { describe, expect, it } from 'vitest';
import { isStaleResponse, RESPONSE_SCOPE } from '@/features/ml/store/fence';
import type { WorkerResponse } from '@/features/ml/worker-protocol';

// V72: the fence became one table the compiler keeps complete. These are the
// two hand-kept sets it replaced, frozen as they stood at V71: nothing may
// have changed scope in the move.
const TRAINING_AT_V71 = ['model-start', 'model-result', 'train-complete', 'train-cancelled'];
const DERIVED_AT_V71 = [
  'insights',
  'what-if-result',
  'explanation',
  'replay-result',
  'counterfactual-result',
  'tune-progress',
  'tune-complete',
  'tune-cancelled',
  'curve-progress',
  'curve-complete',
  'curve-cancelled',
  'robust-progress',
  'robust-complete',
  'robust-cancelled',
  'batch-scored',
  'batch-error',
  'submission-built',
  'submission-error',
  'threshold-result',
  'multiclass-decision-result',
  'multiclass-decision-tested',
  'segments-result',
  'uncertainty-result',
  'conformal-result',
  'group-audit-result',
  'model-json',
  'predictions-csv',
  'python-script',
];

describe('RESPONSE_SCOPE', () => {
  const kinds = Object.keys(RESPONSE_SCOPE) as WorkerResponse['kind'][];

  it('files every answer where the two sets of V71 filed it', () => {
    for (const kind of kinds) {
      const before = TRAINING_AT_V71.includes(kind)
        ? 'training'
        : DERIVED_AT_V71.includes(kind)
          ? 'derived'
          : 'free';
      expect(RESPONSE_SCOPE[kind], kind).toBe(before);
    }
    expect(kinds.filter((kind) => RESPONSE_SCOPE[kind] === 'training').sort()).toEqual(
      [...TRAINING_AT_V71].sort(),
    );
    expect(kinds.filter((kind) => RESPONSE_SCOPE[kind] === 'derived').sort()).toEqual(
      [...DERIVED_AT_V71].sort(),
    );
  });

  it('fences a training answer outside a run, and a derived one once the run is gone', () => {
    expect(isStaleResponse('model-result', 'training')).toBe(false);
    expect(isStaleResponse('model-result', 'done')).toBe(true);
    expect(isStaleResponse('model-result', 'idle')).toBe(true);
    expect(isStaleResponse('insights', 'done')).toBe(false);
    expect(isStaleResponse('insights', 'training')).toBe(true);
    expect(isStaleResponse('insights', 'idle')).toBe(true);
  });

  it('never fences an answer tied to no run', () => {
    for (const status of ['idle', 'training', 'done'] as const) {
      expect(isStaleResponse('parsed', status)).toBe(false);
      expect(isStaleResponse('error', status)).toBe(false);
      expect(isStaleResponse('model-loaded', status)).toBe(false);
    }
  });
});
