---
slug: formats
kind: reference
order: 5
title: Reference — file formats
summary: What LabML reads, what it writes, and the exact shape of the model manifest.
---

## What can come in

| Format               | Where               | Notes                                                                |
| -------------------- | ------------------- | -------------------------------------------------------------------- |
| CSV                  | everywhere          | delimiter detected by evidence; comma, semicolon, tab                |
| TSV                  | everywhere          | a special case of the above                                          |
| Excel (.xlsx)        | ML Lab, Data Studio | first sheet, first row as header; in SQL through the table `cleaned` |
| Parquet              | SQL console         | read by DuckDB                                                       |
| JSON                 | SQL console         | array of objects                                                     |
| LabML model (.json)  | ML Lab              | an export, re-imported — see below                                   |
| LabML recipe (.json) | Data Studio         | an exported recipe, replayed with its fitted values                  |
| LabML backup (.json) | ML Lab              | runs, ledger, kept datasets: merged, see below                       |
| Image                | vision              | JPEG, PNG, WebP — whatever the browser decodes                       |

### Encoding and decimal separator

Encoding is established **by trying**: UTF-8 in strict mode throws on cp1252
accents, so the fallback is a certainty. The decimal separator is decided **per
column**: a column is rewritten only when at least 90% of its values are
comma-decimal numbers **and** it would otherwise not be numeric at all. A text
column holding « screw, flat head » comes out untouched.

### Dates

One pattern decides both that a column is a date column and how each of its
cells is read. A column offered for a chronological split or a forecast is
therefore a column the lab can read.

| Written as                                                     | Read as                                         |
| -------------------------------------------------------------- | ----------------------------------------------- |
| `2025-03-01`, `2025/03/01`                                     | the 1st of March 2025                           |
| `2025-03`                                                      | the first day of that month                     |
| `2025-03-01 10:30`, `2025-03-01T10:30:15.5`                    | the same day, with its time                     |
| `2025-03-01T10:30:00Z`, `+02:00`, `+0200`                      | an instant, with its offset from UTC            |
| `31/12/2025`, `31-12-2025`, `31.12.25`, with or without a time | day and month in the order of the column, below |

**One order per column.** `03/04/2025` does not say whether it is the 3rd of
April or the 4th of March. The column does: a number above 12 cannot be a
month, so `13/04/2025` proves day first and `04/13/2025` proves month first.
The whole column is read in the order its own cells prove:

- only day-first proofs, or only month-first proofs: that order, for every
  cell;
- no cell proves anything, as in twelve months each dated on the 1st: day
  first, announced as **unproven**;
- both: the order with the most proofs holds. The cells that prove the other
  one are not read as dates, and they are counted.

The order, the number of cells that prove it and every cell set aside are
shown wherever the column is used: under the leaderboard of a chronological
split, in the model card, under a forecast, and beside the derived columns of
a recipe. A year-first column needs no order and adds no line.

**No date is invented.** `31/02/2025` and `2025-02-30` name a day that does not
exist. The cell is unreadable and counted; it is never moved to March.

**Two-digit years follow one rule.** 00 to 68 is 2000 to 2068, 69 to 99 is 1969
to 1999, whatever today's date: the same file reads the same way next year.
These cells are counted too.

**An offset gives two readings.** `2025-03-01T23:30:00-05:00` is an instant,
the 2nd of March at 04:30 UTC, and a day as its author wrote it, Saturday the
1st. The instant orders the rows of a split or a series. The written day gives
the year, the month and the weekday of a derived column. Nothing is converted
to the time zone of the browser: the result would depend on the machine.

Not read: month names (`12 March 2025`), named time zones (`Europe/Paris`) and
Unix timestamps. Such a column stays text, or a number.

## What can come out

| Format         | Contents                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------ |
| CSV            | cleaned dataset, batch predictions, SQL result                                                   |
| Parquet        | SQL result, through `COPY … TO`                                                                  |
| JSON           | trained model with its manifest; cleaning recipe; reference profile; data contract               |
| HTML           | run report, self-contained and readable offline                                                  |
| HTML, Markdown | model card of a run: what it is for, built on, worth, and what was never checked                 |
| Python         | a run as a scikit-learn script: the rows of each split, the preprocessing, each model translated |
| JSON           | a backup of the run history, the test-set ledger and, by choice, the kept datasets               |

## The model manifest

A model export is JSON that re-imports into a fresh session. It carries the
family, its learned parameters, the full pipeline (encodings, scalings, the
TF-IDF vocabulary where relevant) and a manifest:

```json
{
  "app": "LabML",
  "formatVersion": 6,
  "model": "logistic",
  "task": "classification",
  "target": "survived",
  "seed": 42,
  "createdAt": 1759312800000,
  "sourceDataset": { "name": "titanic.csv", "rowCount": 891 },
  "classes": ["0", "1"],
  "testMetrics": { "accuracy": 0.792 },
  "testRows": 179,
  "pipeline": { "specs": [] },
  "featureNames": ["pclass", "sex", "age"],
  "parameters": {}
}
```

`app` and `formatVersion` are checked before anything else: JSON that is not a
LabML export is refused by name (`not-labml`), not by a crash. Versions 2 to 6
re-import; anything older or newer is refused by name
(`unsupported-version:N`). An incomplete manifest is refused (`bad-manifest`)
rather than completed by guesswork — an export that cannot be trusted to predict
must not predict.

`testMetrics` and `testRows` keep the test score of the run that produced the
export: the honest reference a future batch is compared against.

### The production reference

Since format 5 an export carries a `reference` key: what the columns and the
model's answers looked like when it was exported, so a later batch can be read
against them.

```json
{
  "reference": {
    "v": 1,
    "rows": 570,
    "columns": [
      {
        "kind": "numeric",
        "column": "age",
        "missingRatio": 0.2,
        "mean": 29.6,
        "edges": [14, 19, 22, 25, 28, 31, 36, 41, 50],
        "shares": [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]
      },
      { "kind": "categorical", "column": "sex", "missingRatio": 0, "shares": { "male": 0.65 } }
    ],
    "predictions": { "kind": "classes", "rows": 321, "shares": [0.62, 0.38] },
    "performance": { "rows": 178, "accuracy": 0.82 }
  }
}
```

It holds bin edges, shares and counts, and never a row. The columns are profiled
on the training rows; the answers are read on the rows the model was not fitted
on. A regression stores the bins of its predicted values, its mean squared error
and the spread of its squared errors.

A reference that is not complete is **set aside, not fatal**: the model loads
without it, the panel says the block could not be read, and a batch is then
checked on its labels alone. Exports of formats 2 to 4 carry none and load as
before.

### The multiclass decision policy

An export may carry an optional `decisionPolicy` key, one threshold per class in
the order of `classes`:

```json
{ "decisionPolicy": { "thresholds": [0.5, 0.4, 0.6] } }
```

It is accepted only when all four conditions hold: `formatVersion` is 4, 5 or
6, the task is a classification, `classes` has more than two entries, and `thresholds`
is an array of the same length whose every value is a finite number between 0
and 1. Otherwise the import is refused (`bad-manifest`) — a half-readable
decision rule is a wrong decision rule.

When an imported model carries that policy, scoring a batch adds two columns to
the output CSV: `policy_decision`, the elected class — **empty** when the rule
abstains — and `decision_status`, which reads `decided` or `abstained`. Without
a policy, neither column appears.

### The decision rule

Since format 6 an export may carry a `decisionRule` key with one or both of two
blocks: the threshold of a binary model, and the conformal quantile.

```json
{
  "decisionRule": {
    "threshold": { "threshold": 0.3, "costFp": 1, "costFn": 5 },
    "conformal": {
      "alpha": 0.1,
      "qHat": 0.62,
      "calibrationRows": 48,
      "testRows": 96,
      "coverage": 0.917
    }
  }
}
```

Each figure leaves with where it comes from: the threshold with the two costs
set beside it, the quantile with its level (`alpha` 0.1 aims at 90 %), the rows
that calibrated it and the coverage measured on the test split at export.

A rule decides rows, so unlike the production reference it is **never set
aside**: a block that is not a whole rule for this model refuses the file
(`bad-manifest`). `threshold` needs a binary classifier that gives
probabilities, a cut between 0 and 1 and two costs that are not negative. The
bounds are cuts too, and the panel can suggest them: at 1 only the rows scored
at exactly 1 are flagged, at 0 every row is. Until V83 the import refused them,
so an export written at such a cut could not be read back. `conformal` needs a
level strictly between 0 and 1, a quantile that is not negative (and at most 1
for a classifier, which must give probabilities), whole positive row counts and
a coverage between 0 and 1. A `decisionRule` in a file whose `formatVersion` is
below 6 is refused too: no such file was written by LabML.

When the model carries a threshold, a scored CSV gains `threshold_decision`.
With a quantile it gains `prediction_set` and `set_size` (classes joined by
`|`, an empty cell for an empty set), or `interval_low` and `interval_high`
for a regression. `predicted` stays the model's own answer in every case.
Exports of formats 2 to 5 carry no rule, load as before, and the panel says so.

## The recipe file

A recipe exported from the Data Studio is a JSON file with three parts.

| Key       | What it holds                                                                          |
| --------- | -------------------------------------------------------------------------------------- |
| `options` | The steps: which ones run, the strategy for missing values, the per-column overrides   |
| `fitted`  | What the steps learned on the file: values and column names, never a row               |
| `effect`  | What the recipe did on that file, as counts. Written for the reader, ignored on import |

Under `fitted`: `source` and `rows` name the file the values come from, then
`droppedColumns` lists the constant or near-empty columns that were removed,
and `columns` gives, per column, the `type` it was read as, the `fill` value
of its blanks and the `fillStrategy` that produced it (a column that asks
for another strategy is fitted again), the `fences` its values are clamped to and the `spellings`
kept for the variants that were merged. A `null` fill or `null` fences mean
the file had none to give: a replay then fills or clamps nothing in that
column, where reading the new file might have found something.

On import, `fitted` is replayed as it is, and a column it does not know is
fitted on the current file and named. A recipe with no `fitted` key, exported
by an earlier version, still imports: its values are read off the current
file, and the panel says so. A key this version does not understand is left
out, never guessed.

## The reference profile

A drift profile stores **bins and shares, never rows**. The profile of a payroll
file describes the shape of the salary distribution and nobody's salary — which
is what makes it safe to commit beside the code.

## The data contract

A contract is JSON exported from the Data Studio and read back by it:

```json
{
  "format": "labml-data-contract/1",
  "source": "cafe-sales.csv",
  "createdAt": "2026-11-13T15:00:00.000Z",
  "rowCount": 118,
  "columns": [
    {
      "name": "quantity",
      "type": "numeric",
      "reading": "number",
      "missingRatio": 0.017,
      "profile": {
        "kind": "numeric",
        "column": "quantity",
        "missingRatio": 0.017,
        "mean": 2.55,
        "edges": [1, 2, 3, 4],
        "shares": [0.22, 0.28, 0.25, 0.17, 0.08]
      }
    }
  ],
  "rules": [
    {
      "kind": "validity",
      "rule": "negativeAmount",
      "columns": ["quantity"],
      "bound": { "min": 0 },
      "failures": 0,
      "tested": 116
    }
  ]
}
```

`reading` is what the contract requires of a column; `type` is the type the lab
inferred, kept for the reader. `profile` is present where a distribution means
something: a numeric, categorical or boolean column. Each rule keeps how often
it failed at the reference, since a rule already failing there is not broken by
the same rate.

A file that is not a whole contract is **refused, not applied in part**: an
unknown format, a column with no reading, an unknown rule, a rule naming a
column the contract does not describe. A clause silently dropped would be a
check silently skipped.

## The backup file

One JSON file holds what the ML Lab keeps in the browser. Its first field names
the format, so a file that is something else is refused before anything is
read from it:

```json
{
  "format": "labml-backup/1",
  "app": "1.76.0",
  "exportedAt": 1796519166562,
  "runs": [],
  "ledger": [],
  "datasets": null
}
```

| Field      | Contents                                                                                       |
| ---------- | ---------------------------------------------------------------------------------------------- |
| `runs`     | every stored run as the history holds it: configuration, metrics, analyses, notes, never rows  |
| `ledger`   | every reading of the test-set ledger: fingerprints, no column name                             |
| `datasets` | the kept datasets, compressed; `null` when they were left out, an empty list when none is kept |

A run points at its dataset by a number that only means something in the
browser that wrote the file. A restore gives each dataset a new number and
re-points the runs; a run whose dataset is not restored loses the link, and the
report counts it.

Each dataset costs about one and a half times its stored size in the file
(measured 1.45 to 1.47): its text is compressed into units that take two bytes
in the browser and about three in a file. The card announces the file size.

A file that is not a whole backup is **refused, not restored in part**: a
malformed run, reading or dataset names its table and its position, and nothing
is written. A file written by a later format is refused too, since it may hold
tables this version does not know.

## The limits

| Limit          | Value                  | Why                                                                                   |
| -------------- | ---------------------- | ------------------------------------------------------------------------------------- |
| Memory budget  | rows × columns, capped | reading stops and says so (`too-large`) instead of killing the tab, in every section  |
| Served file    | 25 MiB                 | Cloudflare Pages hard limit; the language model is split to respect it                |
| Target classes | at most 20             | beyond that the task is no longer a usable classification                             |
| Backup file    | 256 MiB                | above any backup the lab writes; a larger file is refused unread (`backup-too-large`) |

## Where to go next

- [Score a new batch](/docs/scorer-un-lot) — the input format most often in question.
- The [refusals table](/docs/refus) if a file was refused by name.
