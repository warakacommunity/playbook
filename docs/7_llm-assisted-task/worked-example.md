---
ready: true
sidebar_position: 14
sidebar_label: "Worked Example"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.12 Worked mini-example (end-to-end)

**Goal:** build a sentiment dataset for an under-resourced variety where
only ~300 human-labelled tweets exist.

1.  **Calibrate (Ch.3, §7.5.1).** Native speakers gold-label 200
    held-out tweets; run the candidate LLM; compute LLM–human κ vs.
    human–human κ.

1.  **If calibration passes:** use the LLM to **pre-label** a fresh
    batch with confidence scores; route high-confidence to spot-check,
    low-confidence/disagreement to full human annotation.

1.  **If you also need balance:** the real data is 80% neutral; use
    **template-based generation** with native-speaker-verified few-shot
    exemplars to add minority-class (positive/negative) examples, tagged
    `source=LLM-gen`.

1.  **Clean & dedupe** synthetic against real (near-duplicate removal).

1.  **Validate:** native-speaker intrinsic review on a sample; diversity
    metrics vs. the human set; then **task-based** — train on real-only,
    synthetic-only, and 3–4 hybrid ratios, evaluate all on a
    **human-only** test set, pick the ratio that wins.

1.  **Document & disclose:** datasheet + synthetic supplement, per-item
    provenance, model/prompt cards.

1.  **Release** under the project's licence and governance (Ch.6),
    versioned for the lifecycle (Ch.9).
