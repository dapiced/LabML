---
slug: reference-ml
kind: reference
order: 2
title: Reference — ML Lab
summary: What each ML Lab panel does, what it computes exactly, and what it does not claim to do.
---

To consult, not to read. One panel per section, in the order they appear below
the leaderboard.

:::try /ml?demo=titanic&target=survived | Open the ML Lab with titanic ready

## Reading the file

The file is read in the browser. Encoding is settled **by trying**: UTF-8 in
strict mode throws on cp1252 accents, so the fallback is a certainty rather than
a preference. The delimiter is the candidate that splits every sampled line into
the same number of columns. The decimal separator is decided **per column**,
never per file, and a column is rewritten only when at least 90% of its values
are numbers in that form.

The reading is announced with its counts when it departs from the default. A
plain UTF-8 comma file gets no card: no friction for the ordinary case.

## Profile and choosing the target

Every column gets an inferred type (numeric, categorical, boolean, text, date),
its distinct count, its missing rate and its extremes. Choosing a target
triggers task detection (binary, multi-class, regression) and **leak
detection**: a column that almost perfectly mirrors the target is excluded
automatically and named.

**Twin columns** are flagged too, as soon as the file is read: two columns that
map one to one (`class` and `pclass`), or one that can be read off another
(`adult_male` off `who`). Unlike a leak, a twin is **not excluded**: its card
says so and leaves the choice to you. Twins split the importance and the
Shapley values between them, and let a counterfactual change one without the
other. Measured on titanic over ten splits, removing them moves no score (0.813
against 0.814 of mean accuracy): it is about reading the model, not about its
performance. The test is exact, on values seen often enough to judge: it found
the three pairs of titanic and nothing on the nine other demo files.

While a run trains, and while anything computed from it is running
(hyperparameter search, learning curve, robust ranking, batch scoring), the
target and the columns are **locked**. Changing them at that moment would file
results under a question they do not answer; wait for the end or cancel.

## Training and the leaderboard

Eight hand-written families, plus an ensemble, plus a naive baseline. Split
**64 / 16 / 20** — training, validation, test — seeded at 42.

The winner is **elected on validation**; the published figure comes from the
**test** set, never touched to choose. The gap between the two is displayed:
that is the price of selection, and hiding it would make the score flattering.

The baseline always answers the majority class (or the mean for regression). A
model that does not beat it has learned nothing, whatever its absolute score.

The split is stratified by class. A class with **a single row** stays on the
training side: sending it to test would leave the models with no example of it
at all. If every class has a single row, nothing is left to test on, and
training refuses with `too-few-rows` rather than publishing metrics computed
over an empty set.

Precision, recall and F1 are **macro** averages, computed as scikit-learn does:
over the classes present in the true labels or in the predictions. A class
absent from both does not count as a zero; a class that is predicted but never
true does, because those predictions are all wrong.

### Ranking on something other than accuracy

The ranking metric is a choice: accuracy by default, F1, recall, precision,
ROC-AUC on two classes, and since V73 **log loss** and **Brier**. Whatever the
metric, validation chooses and the test set measures.

Accuracy only looks at which side of the fence a prediction falls: saying 51 %
or 99 % for a row that turns out positive counts the same. When the probability
itself is used (a decision threshold, a cost, a list sorted by risk), its
quality is what matters, and two scores measure it. Both are lower-is-better.

- **Log loss**: the mean of −log(probability given to the true class). It
  punishes hard an answer that was announced with confidence and is wrong.
- **Brier**: the mean squared gap between the probability announced and what
  happened, halved so that on two classes it is the usual (p − y)². It is
  bounded: no single row decides the order.

Measured on the four classification demos, ten seeds, a quarter of the rows
kept away from everything: the crowned model differs from accuracy's in 5 to 9
runs of 10. The choice holds on the rows kept away where it matters: on reviews
the log loss of the champion falls from 2.88 to 0.78, on iris from 0.27 to
0.12, for 1.3 accuracy points lost at most (and a gain on iris). On fraud and
titanic it changes little. Log loss is also the fragile one: on a validation
set of a few dozen rows, naive Bayes reached 7.1 and k-NN 3.2 because of a
handful of confident mistakes. That is why the interface points to Brier on
small files.

The tree and the forest give no probabilities here. Under log loss, Brier or
ROC-AUC they are **placed last and named**, not found worse.

Under the leaderboard, « Quality of the probabilities » lists log loss, Brier
and the **calibration error** (ECE) of each family on the test rows. The
calibration error asks: when the model says 80 %, is it right 80 % of the time?
It is shown and never ranked on, for a reason the table itself displays: the
naive baseline always announces the share of each class, so its calibration
error is 0.001 to 0.009 on the demos, and it tells every row the same thing.
Below 100 test rows the column is not shown: spread over ten bands, the figure
moved from one seed to the next by as much as its own size.

## What stands in for a missing cell

A model cannot read an empty cell. Before training, a missing or unreadable
number becomes the **median** of the training rows, a missing category the
**most frequent** one, and a missing text is left with no word at all. The fill
values are fitted on the training rows only.

Since V71 this is counted. Under the leaderboard, in the report and in the model
card, each filled column says how many cells were empty, how many held something
that could not be read as a number (more often a reading problem than a gap),
and what stood in for them. A scored file says the same for its own rows. The
usual markers of a missing value (`NA`, `n/a`, and the like) count as empty.

A column filled past **one half** is said to be mostly its fill value. That is a
reading rule, not a threshold drawn from scores: on titanic, `deck` is 77 %
empty, and keeping it, dropping it or recoding it as known/unknown gives 0.813,
0.818 and 0.817 of mean accuracy over ten splits, which is noise. What changes
is how to read its importance: it is that of a mostly constant column.

## The run journal

Some steps of a run are best-effort: the ensemble is optional, the helper
workers only buy time, a family that fails one fold of the robust ranking still
reports the others. When one of them gives up, the run stays usable and the
**run journal** says what happened, next to the result it affects and in the
HTML report: which step, which family, how many times, and the error it met.

A run where every step succeeded shows no journal at all. The journal stays in
the run; nothing is sent anywhere.

## How solid the numbers are

The test set is bootstrap-resampled 1,000 times and the metric recomputed each
time; the interval is where it lands 95 times out of 100. Draws are **paired**
across models, so comparisons are legitimate. These intervals measure
sensitivity to the test draw — **not** training variance, and the panel says so.

A wide interval is information, not a defect.

## Has this test set been used too much?

Inside one run, validation chooses the winner and the test set only measures
it. Across runs nothing enforced that rule: train, read the test score, drop a
column, train again, keep the better of the two, and the test set has just
chosen. The score that survives is the luckier one.

The **test-set ledger** counts, for the file and target you are working on, how
many **distinct configurations** the current test set has scored. A
configuration is a set of columns plus the class weighting. Training the same
one again counts for nothing: the lab is deterministic, the numbers are the
same, and reading a number twice chooses nothing.

| Runs scored | What the panel says                                         |
| ----------- | ----------------------------------------------------------- |
| 1           | a measurement: nothing was chosen with it                   |
| 2 to 4      | comparing is already choosing; the effect is small          |
| 5 to 9      | **worn**: read the best score as optimistic                 |
| 10 and more | **spent**: the test set no longer tells better from luckier |

The two marks were measured, not taken from a formula. On the three demos, a
user who keeps the best test score of 5 configurations sees it 0.2 to 0.8 times
the split-to-split noise above what the same configuration gets on another
split, and up to that noise itself from 10. On titanic that is +1.7 accuracy
points at 5 runs. The closer the configurations really are, the more the best
one is only the luckiest.

From the worn mark the panel offers a **fresh split**: the next seed, a test
set this file never had. Train once the configuration you settled on, and read
that score. Three things to know:

- a fresh split deals **the same rows** again. It is not new data, and the
  panel counts how many splits the file has been dealt;
- the offer waits for the worn mark on purpose: a split redrawn at will is one
  more thing to shop with;
- a **chronological** split has one test set, the newest rows. No other draw
  exists, and the panel says that only newer data can replace it.

The ledger is kept in this browser, apart from the runs: deleting a run does
not un-read its test set. It stores a fingerprint of each configuration, never
a column name or a row. The count as it stood joins the run, its report and the
limits of its model card.

Because it lives in the browser, the ledger is lost with the browser's storage,
and a lost ledger restarts at « first reading » without a word. A
[backup](/docs/sauvegarder-et-restaurer) carries it, and restoring one can only
add readings, never remove any.

## Is the ranking real?

On demand: 5 repetitions × 2 halves, ten fits per family, with a mean, a spread,
and how often the leader actually beat the runner-up. The test set stays **out**
of the folds: this re-ranks, it does not re-test.

## Hyperparameter search

Seeded random search, up to 16 configurations, scored by 3-fold cross-validation
**on the training split only**. The test set is scored exactly once, at the end.

## Learning curve

One model retrained on growing, nested fractions of the training split, each
scored on the same full test set, with a bootstrap band. If the curve is still
climbing at the right edge, collecting more rows is worth it; if it is flat,
work on features or the model.

## Explanations

- **Plain read**: the score, the gap to the baseline, recall, the decisive
  columns.
- **Confusion matrix**, **ROC curve**, **permutation importance**
  (model-agnostic: the accuracy drop when the column is shuffled).
- **Partial dependence**: the average prediction as a column sweeps its range,
  everything else unchanged.
- **What-if**: edit the values, the prediction recomputes locally.

## Prediction sets

A prediction is one answer; it does not say how sure the model is of this row.
The prediction-sets panel makes the model answer with a **set of classes** («
cat or lynx »), or a **value with a margin** (« 42 ± 6 »), sized so the truth
falls inside at the rate you choose: 80, 90 or 95 %. A wide answer is the model
saying it cannot tell.

The method is split conformal prediction. On rows the model was not fitted on,
the lab measures how wrong it is, takes the quantile of those errors at the
level asked, and uses it as a threshold for any new row.

The lab does not ask to be believed. The threshold is calibrated on one half
of the test split and **measured on the other**, both ways, and the measured
coverage is shown beside the target with its interval. The validation split is
not used: it chose the winning model, which makes its errors look smaller than
they are.

Three limits, stated on the panel too:

- the promise is an **average** over rows like these, not a promise for each
  class, each segment or each row;
- it stops holding when new data drift away from the data of the run;
- a regression margin is the same for every row.

When the test split is too small for the level asked (95 % needs 19 rows per
half), no threshold is given and the panel says how many rows are missing.

### Onto a scored file, and into the export

The panel has a box, « write these sets or intervals into scored files and the
model export », **off until you tick it**: the analysis runs on its own after
every training, and a file must not gain columns nobody chose. Ticked, every
scored row gets its set (`prediction_set`, `set_size`) or its interval
(`interval_low`, `interval_high`), and the export carries the threshold with
its level, the rows that calibrated it and the coverage measured here. A
re-imported model then writes the same sets on the same rows.

The scored file says what the threshold gave: how many rows got one class,
several, none. When the file carries the target, it also gives the coverage
observed on it, with its interval, beside the one measured on the test split.
Without a target it says the coverage cannot be measured there, and points to
the production check.

That figure is a reading, never a promise, for two reasons the lab measured:

- **one threshold from few rows is itself a draw.** Measured on 2,000 fresh
  rows of the same kind, a 90 % threshold calibrated on 80 test rows covered
  82, 89 and 90 % across three training draws;
- **a small batch moves a lot.** On the demo files, ten seeds and a quarter of
  the rows kept aside, the coverage on those rows averaged 76 to 83 % for 80
  aimed, and ranged from 59 to 100 % on batches of 37 to 222 rows. On the
  drifted iris batch it read 72 % for 80 aimed.

## Decision threshold

Precision-recall curve, calibration curve, and a threshold **you** decide,
priced by your false-alarm and missed-case costs. A probability is not a
decision; the threshold is saved with the run.

The « best for these costs » suggestion is picked on the **validation** split,
and the figures beside it are measured on the test set, which had no say in the
choice. A threshold picked on the test set would be fitted to it, and its
metrics would stop being a measurement. When a run has no validation split
holding both classes, no threshold is suggested and the panel says why.

**Flagging nothing is an answer too.** When a false alarm costs far more than a
missed case, the cheapest decision on validation can be to flag no row at all.
That is not a threshold: the panel says it in a sentence and offers no button,
since even at 0.99 the slider still flags the rows the model is surest of.
Until V83 it came back as a threshold of 1.00, which flags every row whose
probability is exactly 1. K-nearest neighbours and naive Bayes give such rows,
2 to 56 % of the validation rows on the binary demos, and for them the saving
shown beside the suggestion was priced for another decision than the one
picked: a displayed figure moved in 428 cases of 2,940 measured, and in none on
the other models. The resamples that preferred to flag nothing are now counted
beside the range.

### How sure a suggestion is

**A threshold picked on a hundred rows is a draw.** Resample the validation
rows and pick again: over 20 seeds, the threshold suggested moved across a
range 0.27 to 0.36 wide on titanic (133 validation rows) and 0.40 to 0.47 wide
on fraud (96 rows, 8 of them frauds). The panel shows that range beside the
suggestion.

**The costs imply a threshold of their own.** If a missed case costs five times
a false alarm, flagging a row once its probability reaches 1 / (1 + 5) minimises
the expected cost, as far as the probabilities are calibrated. Nothing is picked
on any row. Measured on the test rows of the three binary demos, for three
pairs of costs, this threshold cost as little as the one picked on validation,
or less, in 8 cases of 9: 104.1 against 110.3 on titanic, 12.2 against 14.3 on
fraud. The panel offers both, and the calibration curve beside them says how
far the second can be trusted.

**Each one says what the validation rows can tell.** The panel estimates what
a threshold saves against the model's own answer, per 100 rows, with the
interval that 90 % of resampled validations give. For the threshold picked on
validation the saving is read on the rows left out of each resample, since a
saving read on the rows that chose it is optimistic. Then one of two verdicts:

- **the validation says it pays**, when the whole interval is a saving. Over
  the 360 verdicts of the measure, 12 said so, and the 12 thresholds cost less
  on the test rows;
- **it cannot tell**, with the number of rows that could not. That is the
  usual answer on a few dozen rows, and it is the honest one.

There is no third verdict. An interval wholly on the losing side was wrong 7
times in 9 on the fraud demo, so it is not announced as a loss. And no
resampled rule replaced the suggestion: the median of resampled thresholds and
the middle of the flat part of the cost curve cost the same on test.

The table under the suggestions still measures the threshold you set on the
test split. That is the figure to read; the lines above say how much to expect
of it beforehand.

### The threshold decides scored files

On a binary model, the threshold you set **decides every scored file and
leaves with the model export**. Left at 0.50 it is the model's own answer and
nothing changes: the file is the same, character for character. Moved, a scored
file gains a `threshold_decision` column beside `predicted`, which stays the
model's own answer, and the result counts the rows decided otherwise. The
export carries the threshold with its two costs, and a re-imported model
decides the same rows the same way.

Until V75 the threshold stayed in its panel: a file was decided at 0.5 whatever
the slider said, and nothing said so. On titanic, a threshold picked for a
missed case five times dearer than a false alarm moved 15 to 113 rows of 222.

When the file carries the target, the result prices both decisions with your
costs, side by side, and says which one cost less. Read that line. Over ten
seeds, with a quarter of the rows kept aside, the threshold suggested on
validation cost less on those rows on titanic (119.5 against 121.3 on average)
and **more** on fraud (17.0 against 15.2) and on reviews (14.1 against 11.6). A
threshold picked on a few dozen validation rows is itself a noisy figure.

## Deciding across several classes

Past two classes, a single slider no longer cuts it. The multiclass decision
panel gives you **one threshold per class** and a rule stated out loud: a class
is a candidate when its probability reaches its own threshold; among candidates,
the one with the largest normalized margin wins; ties are broken by class order,
always the same order.

When no class clears its threshold, the rule **abstains** and says so. It does
not quietly fall back to the most probable class — that silent fallback is
exactly what a threshold exists to prevent. Setting every threshold to zero
reproduces argmax exactly, with full coverage: the default rule changes nothing
until you ask it to.

Two accuracies sit side by side: overall accuracy, where an abstention counts as
an error, and accuracy conditional on the decided rows. The first answers "how
good is the system", the second "how good is the rule when it commits".

The editor works on the **validation split**, never on test. You freeze the rule
before revealing the test result; changing it afterwards marks that result as
exploratory rather than pretending it was earned blind. With no validation split
— a dataset too small, for instance — the panel explains why it is absent.

## Where the model fails

The test set is sliced by each categorical column — **including those outside
the features**, where proxy effects can hide. Slices under 8 rows are excluded.
A gap is a lead to investigate, not a verdict.

## Does the model treat groups differently?

The segment analysis looks at every column and asks where the model is weakest.
The **group audit** asks another question, about **one column you name**: a
model can be 80 % accurate everywhere and still say « yes » to most of one group
and few of another, or miss more real cases in one of them.

For a binary target each group gets three rates, each with an interval:

- **said « yes »**: the share predicted positive (the gap between groups is
  demographic parity);
- **real cases found**: the share of true positives found (equal opportunity);
- **false alarms**: the share of true negatives flagged.

Every gap is read against the largest group and carries its own interval. When
the interval contains zero, the gap is inside the noise. That is **not** proof
of equal treatment: with few rows, only a large gap would show, and the panel
says so. A multiclass target gets the share of correct answers per group; a
regression gets the mean error, signed and absolute.

Three rules, stated on the panel:

- **the lab does not decide which column is sensitive**: you name it, and
  nothing runs until you do. A column kept out of the features can be audited
  too: a model can reach it through other columns that stand in for it;
- **a gap is a finding, not a verdict**: no legal threshold is applied and
  nothing is corrected;
- **a group too small is not compared**: under 20 test rows it is listed with
  its size, and a rate resting on fewer than 10 cases is not computed.

The decision audited is the one you set: the threshold chosen in the decision
panel when there is one, the model's own answer otherwise.

## The model card

The run report is a technical account for whoever trained the model. The
**model card** is for whoever must decide to use it or approve it: what the
model is for, what it was built on, what it is worth, where it fails, and what
was never checked. It downloads as HTML or Markdown, from the run on screen and
from any stored or shared run.

Two rules shape it:

- **Nothing is invented.** The intended use, what the model must not be used
  for and who answers for it are typed by you. Left empty, the card writes « not
  stated » and says on top that it is incomplete. It does not guess a purpose.
- **What was not assessed is listed.** An analysis nobody ran (the robust
  ranking, the segments, the prediction sets…) appears under « Not assessed »
  instead of disappearing. A group audit that was never run is listed there
  too: a silent card would read as « checked, nothing found ».

The analyses attached to a run describe the model that was inspected when they
were computed, which is not always the winner. Each section names its model and
says so when it is not the one the card is about.

The card holds figures only, never a row of the data. What you type is kept
with the run in your browser and travels in its share link.

## Replaying one row

The what-if panel can **replay** its row through the inspected model: the
questions a decision tree asked, the count of a forest's trees, the five rows a
k-NN compared it to, the prediction a boosting builds round after round. The
replay walks the model itself, so its last step is the prediction shown, and its
questions are written in the units of the file. See
[replay a prediction](/docs/rejouer-une-prediction).

## What would change the answer

On a classification, the same panel can look for a **counterfactual**: the
smallest change of the row, one column or two, that makes the inspected model
answer another class. Only values observed in the training rows are tried, the
columns you lock are left alone, and each change comes with two readings: whether
the changed row still looks like a training row, and how many of the other
trained models follow. See
[find what would change a prediction](/docs/chercher-un-contrefactuel).

## Export, import, score

The model exports to JSON with its manifest: family, pipeline, versions. It
re-imports into a fresh session and scores a CSV. A frozen multiclass decision
rule travels with the export, and the scored CSV then carries two extra columns
— see [the formats page](/docs/formats). Since format 6 the threshold of a
binary model and the conformal quantile travel too, each with where it comes
from, so a file is decided the same way by the live run and by the export. The five named import refusals are on
the [refusals page](/docs/refus).

Since format 5 the export also carries a **production reference**: shares and
counts describing the columns and the model's answers, never a row. Every batch
scored afterwards, by the live run or by the re-imported file, gets a
**production check**: one verdict (stable, watch, retrain) from three signals,
the columns, the answers, and the performance when the file carries labels. A
drift counts only above its own noise ceiling, and only a measured drop says
« retrain ». See [score a batch](/docs/scorer-un-lot).

A scored file with no label can leave as a **submission file** for a
competition: an identifier and a prediction under the names you give, every row
kept in its order. The measured model predicts by default; the same family
fitted again on every labelled row is offered, and announced as a model nobody
measured. See [score a batch](/docs/scorer-un-lot).

A share link carries the run's metrics and charts in the URL fragment, never
the data. A cut or damaged link never yields a half-read page: if it does not
decode, or if part of the run it carries does not have the shape LabML writes,
the page refuses to show it and says why.

## Forecasting a dated series

When a file carries a date column, the lab can forecast a numeric column over
time. Five hand-written methods compete: naive (the last value), seasonal naive,
simple exponential smoothing, Holt (a trend) and additive Holt-Winters (a trend
and a season). Each is scored **one step ahead** on the last fifth of the series
(8 to 60 points), every forecast made strictly from what precedes it. The lowest
MAE wins, is refitted on the whole series and forecasts 8 to 24 steps.

**The date column is read in one order.** A chronological split and a forecast
both rest on the order of the rows in time. On a file that writes the month
first, reading each cell on its own put 23 of the 48 test rows of the energy
demo outside the newest ones, and the test RMSE of the ensemble read 17.82
where the honest split gives 19.25. The column is now read whole, in the order
its own cells prove. The leaderboard, the model card and the forecast say which
order, how many cells prove it and how many were set aside; the forecast also
shows the rows it leaves out for an unreadable date or value. The rule is on
the [formats](/docs/formats) page.

That MAE is read on the points that chose the method. Measured against points
kept away from everything, it ran about 20 % under what followed on series of 40
to 80 points, and matched it at 240.

**The band is sized step by step.** Forecasting tomorrow and forecasting in two
weeks are not the same exercise, and a band of constant width says they are.
From each point of the holdout the winner forecasts several steps, and the
errors are kept per distance. At a given distance the half-width is the
⌈(n + 1) × 0.8⌉-th smallest absolute error observed at that distance: the rank
the prediction sets use. A step keeps at least the width of the steps before it.

Before V74 the band was the 10th and 90th percentiles of the one-step errors,
applied flat. Measured on points kept away, for 80 % announced:

| Series                   | Flat band, steps 9 to 14 | Band per step, all steps |
| ------------------------ | ------------------------ | ------------------------ |
| Random walk              | 22 to 28 %               | 74 to 79 %               |
| Autoregressive           | 41 to 55 %               | 78 to 83 %               |
| Trend and season         | 68 to 78 %               | 84 to 88 %               |
| Plain noise              | 68 to 80 %               | 84 to 86 %               |
| energy demo, kwh         | 67 %                     | 84 %                     |
| energy demo, temperature | 69 %                     | 80 %                     |

Widening the flat band as the square root of the distance was measured too and
set aside: correct on a random walk, where it is true by construction, it
covered 96 to 100 % wherever the error does not grow.

**No band where the past cannot size one.** At step h the holdout holds
`holdout − h + 1` errors. Under five, no band is drawn at that step: the line of
the forecast goes on alone, and the panel says at which step the band stops. On
a series of 40 points that is step 4 of 14.

**The coverage is read, not promised.** At each step the earlier half of the
errors sizes a band and the later half is read against it; the panel gives the
count. Against points kept away, this reading runs 0 to 12 points above the
truth on average and moves by 8 to 20 points from one series to the next, so it
comes without a verdict, and it is not stated under 20 forecasts read. Unlike
the prediction sets, there is no guarantee here: successive errors of a series
are not exchangeable.

The forecast downloads as a CSV: the date, the value, and the two bounds, left
empty where there is no band.

## Comparing runs

Two runs side by side (`/ml/compare/:a/:b`) or up to six
(`/ml/compare-many/:ids`): configuration, features added or removed, per-model
leaderboard, cross-run uncertainty.

## Backing up what the browser keeps

The **Backup** card under the history writes one file with the runs, the
ledger and, by choice, the kept datasets, and merges such a file back.

- **Merge, never replace.** What the file holds and the browser lacks is
  added; what both hold is left as it is and counted. Nothing is deleted, and
  restoring the same file twice changes nothing.
- **How a run is recognised.** By the instant it was saved, its file, its
  target and its seed, not by its name: a run you renamed is still the same
  run.
- **How a dataset is recognised.** By its name and its full content. Two
  different files of the same name both stay.
- **Datasets are a choice.** With them the file contains the data itself;
  without them the runs come back without the link to their data, and the
  report counts how many.
- **The browser budget holds.** A restored dataset that does not fit the 50 MB
  kept-dataset budget is left out and counted, never trimmed.
- **The storage promise.** The card shows whether the browser keeps this
  storage until you clear it, and asks it to on a click. The answer is the
  browser's own.

The step-by-step is on [its own page](/docs/sauvegarder-et-restaurer).

## Where to go next

- [Score a new batch](/docs/scorer-un-lot), [compare two runs](/docs/comparer-deux-runs), [read a curve](/docs/lire-une-courbe) — the gestures, one per page.
- [The method choices](/docs/methode) — why the baseline, the intervals and seed 42.
