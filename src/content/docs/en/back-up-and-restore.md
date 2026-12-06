---
slug: sauvegarder-et-restaurer
kind: how-to
order: 8
title: Back up and restore
summary: Your runs, your kept datasets and the test-set ledger live in this browser only. Here is how to hold a copy, and how to bring it back.
---

## Why bother

Everything the lab remembers is in this browser's storage: the run history,
the datasets you chose to keep, and the test-set ledger. Nothing is on a
server, which is the point, and it also means nobody else has a copy.

A browser may clear that storage on its own when the disk fills up. A profile
gets wiped, a laptop gets replaced. Losing the runs is annoying. Losing the
**ledger** is worse, and silent: it restarts at « first reading » on a test set
that ten runs already chose with, and the next score looks more trustworthy
than it is.

Two gestures answer that, and they do different jobs:

- **asking the browser to keep the storage** lowers the odds of losing it;
- **a backup file** is what survives when it is lost anyway.

## Write a backup

1. Open the **ML Lab** and scroll to the history. The **Backup** card sits
   under it.
2. Read the line « The file will hold … »: it counts the runs and the ledger
   readings about to be written.
3. Decide about the datasets. The box **Include the kept datasets** is ticked
   by default and shows what they will weigh in the file.
4. Press **Download the backup**. The file is named `labml-backup-` followed by
   the day, and the card confirms what it wrote and its exact size.

The file is built in the tab and handed to you. It is not sent anywhere.

### With or without the datasets

|                      | With the datasets                   | Without                         |
| -------------------- | ----------------------------------- | ------------------------------- |
| What the file holds  | runs, ledger, **the data itself**   | runs and ledger: figures only   |
| After a restore      | each run can reopen its data        | runs come back without the link |
| Where it may be kept | wherever that data is allowed to be | anywhere a report may be        |

A run stores metrics, never rows. A kept dataset **is** the rows. If the data
is sensitive, untick the box: the history and the ledger are what cannot be
rebuilt, and the data can be loaded again from where it lives.

## Restore

1. In the same card, press **Restore a backup…** and choose the file.
2. Read the report. It counts, table by table, what was added and what was
   already here.

Restoring **merges**. It never deletes and never overwrites:

- a run, a dataset or a ledger reading the browser lacks is **added**;
- one it already holds is **left exactly as it is**, and counted;
- the ledger can therefore only grow. Restoring the same file twice changes
  nothing, and the report says « Nothing new ».

So a backup from the office laptop and a backup from the home laptop can both
be restored into one browser: the result is the union.

### What the report can tell you

| The report says                            | What happened                                                                     |
| ------------------------------------------ | --------------------------------------------------------------------------------- |
| « already here »                           | The browser held it. A run is recognised even if you renamed it since             |
| « the file was written without them »      | The backup had no datasets. The runs are back, without the link to their data     |
| « came back without the link to its data » | The run is restored; its dataset is not in this browser                           |
| « does not fit the browser budget »        | A dataset was left out, not trimmed. Forget one, then restore the same file again |

## Ask the browser to keep the storage

The first line of the card says what the browser promises today: either it
keeps this storage until you clear it, or it may clear it on its own.

In the second case a button asks the browser to keep it. The answer is the
browser's, and the card shows it as it came:

- **Chromium-based browsers** decide alone, from how the site is used
  (installed, bookmarked, visited often). They do not ask you, and a first
  visit usually gets a « no ».
- **Firefox** asks you.
- Some browsers do not say. The card then says that it does not know.

The lab asks on your click only, never when the page loads. Whatever the
answer, it changes nothing about the backup file.

## What a backup does not hold

- A model you imported, or a file you scored: neither is stored, so neither can
  be saved. Export the model and download the predictions instead.
- The Data Studio's recipes and contracts: they have their own exports.
- Your language and theme.

The file is plain JSON, not encrypted. If it holds datasets, treat it as you
treat those datasets.

## Where to go next

- [Every refusal](/docs/refus) if a file was refused by name.
- [Formats](/docs/formats) for what the backup file contains, field by field.
- [ML Lab reference](/docs/reference-ml) on what the ledger counts and why it must not restart.
