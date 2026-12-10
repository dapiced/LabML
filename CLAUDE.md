# LabML: notes for a coding session

LabML is a machine learning lab that runs entirely in the browser: TypeScript strict, React,
Vite, zustand, Web Workers, Dexie. The interface and the documentation exist in English and
in French. Nothing here leaves the tab, and there is no telemetry.

Everything below is already enforced by a test or written in `PLAN.md` (the closed
chapters are in `docs/PLAN-archive.md`). This file only
saves the rediscovery.

## Commands

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm run format:check
```

```bash
npm test
```

```bash
npm run build && npm run bundle:check && npm run e2e
```

- The end-to-end suite runs against `dist`, served by `npm run preview`. **Build first**:
  a stale `dist` makes a new test fail, or pass, for the wrong reason.
- Run the **whole** e2e suite before a push, not only the new spec: a change to a shared
  component breaks tests far from it.
- A unit run can print « passed » and still fail on an unhandled error: read the lines
  « Errors » and « Unhandled » too.
- `npm run changelog` regenerates `CHANGELOG.md` and the version from `PLAN.md` and
  `docs/PLAN-archive.md`. Never edit either by hand. A wave row lives in one of the two
  files, never both; anything that reads « the plan » goes through `scripts/plan.mjs`.
- `npm run xlsx:check` says whether the pinned `xlsx` is still the latest published. It
  needs the network and runs weekly in `.github/workflows/xlsx-watch.yml`, not in CI.

## Tests

- `*.test.ts` runs in Node, `*.test.tsx` in jsdom. A `*.test.ts` that needs the DOM says so
  in its first line: `// @vitest-environment jsdom`.
- Coverage has a floor in `vite.config.ts`, and each entry page a JavaScript budget in
  `scripts/bundle-budget.mjs`. Both are measured figures: raise the first and lower the
  second when a change moves the measure, and say why next to the number.
- Accessibility is checked by axe in `e2e/a11y.spec.ts`, in English, in French, on a phone
  and in dark mode. Selectors there must hold in both languages.
- Never skip, disable or weaken a test to get a green run.

## Adding a request to the worker

The data and training worker speaks one typed protocol. The compiler checks three of these
five steps and refuses to build until they are done:

1. `src/features/ml/worker-protocol.ts`: add the request and its response.
2. `src/features/ml/data/worker/handlers/`: add a handler `(request, state, post)` in the
   module of its domain and an entry in `HANDLERS` (checked: the table is typed on every
   request kind). State shared between requests goes in `worker/state.ts`, never in a
   module variable, and the handler gets a test in `handlers.test.ts`, which runs in Node.
3. `src/features/ml/store/fence.ts`: give the response a scope in `RESPONSE_SCOPE`
   (checked). `derived` for anything computed from a finished run, so a late answer is
   dropped once that run is gone.
4. `src/features/ml/store/responses.ts`: handle the response (checked).
5. `src/features/ml/store/state.ts` and `src/features/ml/lab-store.ts`: the state and the
   action that sends the request. Reset the new state wherever the run is reset.

## Rules a test already enforces

- **Both languages.** Every key of `src/locales/en.json` exists in `fr.json`, and every
  documentation page exists under both `src/content/docs/en` and `fr` with the same slug.
- **Every documentation page ends with a next step** (« Where to go next » / « Et
  ensuite ? ») that carries a link.
- **No wall-clock duration in the documentation.** Timings belong in `PLAN.md`.
- **Every error code thrown is catalogued.** A `throw new Error('some-code')` needs a row
  in `src/features/docs/refusals.ts` and a mention on the refusals page, in both languages.
- **The test counts in `README.md`** equal the latest « N unit tests, M e2e » of `PLAN.md`.

## How a change is made here

- **Measure before building.** When a design choice depends on a number, get the number on
  the demo files first. Several features were dropped or reshaped by their own measure,
  and `PLAN.md` says so each time.
- **Say what is not done.** Each wave has a row in `PLAN.md` with what it measured, the
  defects of its own making, and what it deliberately leaves out. The limits page of the
  documentation is the public side of the same list.
- **Announce, never do silently.** A cap, a fallback, a filled cell, a column set aside:
  each is counted and shown.
- **Validation chooses, test measures.** Nothing is tuned on the test set, and a figure
  read on the rows that chose it is called optimistic.
- A wave label in `PLAN.md` is written `**V72 — delivered**`: the changelog script reads
  that exact form.

## Refused by the project

An AutoML mode, a tenth model family, model-based imputation, tabular deep learning,
telemetry and crash reports, a spreadsheet-style cell editor, hand-written rules in a data
contract. A chat backed by a remote API is postponed by product decision. Do not propose
them again without a new reason.

## Local limits worth knowing

- The `xlsx` dependency comes from a tarball that some sandboxes cannot fetch. There, five
  tests of `spreadsheet.test.ts` and the Excel upload test of `e2e/lab.spec.ts` fail, and
  the typecheck reports its types. CI is the reference.
