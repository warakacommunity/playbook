---
ready: true
sidebar_position: 7
sidebar_label: "LLM-Assisted Annotation"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.5 LLM-assisted annotation (human-in-the-loop)

Here the LLM proposes labels and **humans decide**. Done right, this
multiplies a small annotator pool; done wrong, it launders model bias
into "human-labelled" data.

**The workflow in one line:** LLM pre-labels → confidence-based routing
(high-confidence items get a light human spot-check; low-confidence or
human–LLM disagreement gets full annotation) → active learning sends the
hardest items to humans next → **humans produce the final label**. This
maps onto the **AfriAnnotate** flow (`Collect → Annotate → Validate`)
and onto **AfriFinder** for sourcing verified native-speaker annotators
and Language Leads. Compensate annotators fairly and on time (mobile
money / local payout); verification is real expert labour, not free QA.

## 7.5.1 LLM and human annotator agreement (the calibration gate)

![LLM-assisted annotation loop. An unlabelled item is pre-labelled by the LLM; the calibration gate decides whether the label is trustworthy; high-confidence items get a light human spot-check while low-confidence ones get full human annotation; verified items feed an active-learning loop back to the start.](./images/annotation-loop.png)

*Figure 7.2 — The LLM-assisted annotation loop, gated by the calibration check. Humans always produce the final label.*

Before using an LLM to pre-label *anything*, measure how well it agrees
with your human annotators:

1.  Take a **human-gold sample** (≥100–300 items, more for rare classes)
    annotated independently by native speakers.

1.  Run the LLM on the same items.

1.  Compute **LLM–human agreement** with the same metric you use for
    human–human agreement (Cohen's κ, Fleiss' κ, or Krippendorff's α —
    see Chapter 3).

1.  Compare LLM–human κ against human–human κ.
:::tip[Listing 7.9 — The calibration gate]
Compares LLM–human agreement against human–human agreement to decide whether the model may pre-label.

```python
from sklearn.metrics import cohen_kappa_score
llm_k   = cohen_kappa_score(human_gold, llm_labels)
human_k = cohen_kappa_score(human_gold, human_gold_2)
print(f"LLM κ={llm_k:.2f} | human κ={human_k:.2f}")
print("gate:", "PASS" if llm_k >= 0.8*human_k else "FAIL — candidates only")
```
:::

:::tip[Decision rule]
If **LLM–human agreement is well below human–human agreement**, the
LLM is *not* a reliable pre-labeller for this task/language. Use it
only to surface candidates for full human annotation, never to reduce
human review.
:::

Track the **human edit rate** (how often humans change the LLM's label)
as a live signal once annotation is running; a rising edit rate means
recalibrate or stop.
:::tip[Listing 7.10 — Human edit rate]
Tracks how often humans change the LLM's pre-labels; a rising rate means recalibrate or stop.

```python
def edit_rate(llm_pre, human_final):
    return sum(a != b for a, b in zip(llm_pre, human_final)) / len(llm_pre)
print("human edit rate:", edit_rate(llm_pre, human_final))
```
:::

## 7.5.2 Prompt design and output validation

The prompt *is* the annotation guideline for the model — design it with
the same care.

- State the label schema unambiguously; include 3–8
  native-speaker-verified few-shot exemplars; specify language, dialect,
  script, and register (see [§7.3.2](./selecting-an-llm.md)).

- Constrain the output format (e.g., a fixed label set or JSON) so it is
  machine-checkable.

- **Validate every output** before it reaches a human queue: reject
  off-schema labels, malformed output, refusals, or items where the
  model "explains" instead of labelling. Treat unparseable output as a
  low-confidence item, not a silent drop.

- Version prompts and exemplars and store them with the dataset (the
  prompt-design checklist is in
  [§7.13](./checklists-and-templates.md)).

:::tip[Listing 7.11 — Output schema validation]
Keeps only on-schema labels and routes malformed output or refusals to the low-confidence queue.

```python
LABELS = {"positive", "neutral", "negative"}
def valid(label): return label.strip().lower() in LABELS
clean = [(x, l) for x, l in preds if valid(l)]      # unparseable → low-confidence queue
```
:::

## 7.5.3 Bias, hallucination, and consistency control

- **Bias** — the model can systematically mislabel certain dialects,
  groups, or topics. Audit pre-labels for skew by group and dialect with
  native speakers, not just aggregate accuracy (full treatment in
  [§7.7](./bias-fairness-and-representation.md)).

- **Hallucination** — for generative or extractive labels the model may
  invent spans, entities, or rationales. Ground it in the source text
  and require humans to verify anything the model "added."

- **Consistency** — the same input can get different labels across runs
  or positions. Fix the model version and a low temperature, randomise
  item order, and re-label a held-back duplicate sample to measure the
  model's self-consistency. Inconsistency is itself a reason to
  downgrade to candidate-only use. (Failure modes and mitigations are
  tabulated in [§7.10](./risk-management.md).)

:::tip[Listing 7.12 — Model self-consistency]
Measures agreement between two runs on the same items; low values argue for candidate-only use.

```python
from sklearn.metrics import cohen_kappa_score
print("self-consistency κ:", cohen_kappa_score(run1_labels, run2_labels))
```
:::

## 7.5.4 When NOT to use LLMs

Do **not** use LLM-assisted annotation when:

- The model fails the calibration gate
  ([§7.5.1](#751-llm-and-human-annotator-agreement-the-calibration-gate))
  for your task/language.

- The language is poorly covered — pre-labels will be confidently wrong
  and you cannot cheaply detect it at scale.

- The task is highly **subjective or culturally grounded** (emotion,
  offence, identity), where the model's default frame is the wrong one.

- You are labelling a **test/benchmark set** — keep evaluation data
  fully human to avoid contamination and circularity (Chapter 8).

- The task is **safety-critical** and a labelling error carries high
  cost.

- You cannot verify, document, and disclose the LLM's role.

This is the annotation-side mirror of the chapter-wide decision rule in
[§7.1](./core-principles.md).

## 7.5.5 Cost vs. quality: LLM vs. human

LLM pre-labelling trades money for time, but the trade only pays off
*after* the calibration gate is passed — otherwise you pay to generate
errors that humans must then find and fix.

| Dimension                  | Human annotation                     | LLM-assisted (pre-label + human verify)                       |
|----------------------------|--------------------------------------|---------------------------------------------------------------|
| **Speed / throughput**     | Slow; limited by a small expert pool | Fast first pass; humans only confirm/correct                  |
| **Direct cost**            | Annotator time (fair pay)            | API/compute + reduced human time                              |
| **Quality ceiling**        | High for native speakers             | Capped by model's language coverage; needs human verification |
| **Low-resource languages** | Reliable                             | Often unreliable — high edit rate erases the savings          |
| **Bias**                   | Annotator-dependent, auditable       | One model's bias applied uniformly                            |
| **Consistency**            | Variable across people               | Reproducible if pinned, but can be confidently wrong          |

**How to decide rather than guess.** Run a small pilot on a human-gold
sample and compute the **human edit rate** on LLM pre-labels. Rough
rule: if humans must change a large fraction of pre-labels, verification
costs as much as annotating from scratch *and* you've added bias risk —
use humans. If the edit rate is low and stable, pre-labelling genuinely
saves scarce expert time; spend that saving on harder items (via active
learning) and on broader native-speaker review. Re-measure periodically,
because the edit rate drifts as the data distribution shifts.

## 7.5.6 What to record per item
:::tip[Listing 7.13 — Logging per-item provenance]
Appends a traceable record (source, model, prompt, labels) for every item as JSON Lines.

```python
import json
def log_item(**rec): open("provenance.jsonl", "a").write(json.dumps(rec) + "\n")
log_item(item_id=1, source="LLM-prelabel", model="gemma-2-2b-it",
         prompt_id="v3", llm_label="positive", human_label=None)
```
:::

`item_id`` · source(human/LLM-gen/LLM-``prelabel``) · ``model+version`` · ``prompt_id`` · ``llm_label`` · ``llm_confidence`` · ``human_label`` · ``annotator_id`` · ``agreement_flag`` · timestamp`
