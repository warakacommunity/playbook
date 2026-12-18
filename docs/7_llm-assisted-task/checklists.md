---
ready: true
title: Checklists and templates
sidebar_label: Checklists
last_update:
  date: 2026-12-18
  author: Kedir Yassin Hussen
---

# Checklists and templates

Short lists to run before each stage. Each item points to the page that explains it, so the lists stay short and the reasons stay in one place.

## Prompt design

- [ ] The target language, dialect and region are stated. See [Prompting strategies](./selecting-an-llm.md#prompting-strategies).
- [ ] The script and tone-mark convention are stated.
- [ ] The register is stated (formal or informal, and the domain).
- [ ] The label set is stated without ambiguity. See [Write the prompt like a guideline](./llm-assisted-annotation.md#write-the-prompt-like-a-guideline).
- [ ] Examples were written or checked by native speakers, and they are versioned.
- [ ] Local names, places and topics are in the prompt, so the model does not fall back on foreign defaults.
- [ ] The model version and every generation setting are logged. See [Open or proprietary](./selecting-an-llm.md#open-or-proprietary-and-keeping-runs-reproducible).

## Before LLM-assisted annotation

- [ ] A human-labelled calibration sample exists and covers the rare classes.
- [ ] LLM-to-human agreement uses the same metric as human-to-human agreement.
- [ ] The decision to pre-label, or to use the model only as a candidate, follows the check in [LLM-assisted annotation](./llm-assisted-annotation.md#check-the-model-before-you-pre-label).
- [ ] Items are routed by the model's confidence.
- [ ] The edit rate is tracked over time. See [Decide with a pilot, not a guess](./llm-assisted-annotation.md#decide-with-a-pilot-not-a-guess).

## Before accepting synthetic data

- [ ] A native speaker read a sample, and the generating model did not judge itself.
- [ ] Label balance, length, vocabulary and duplicates were compared with real data. See [Distributional checks](./quality-assurance-and-validation.md#distributional-checks).
- [ ] Diversity was measured, and signs of monoculture were checked. See [Guard against synthetic monoculture](./synthetic-data.md#guard-against-synthetic-monoculture).
- [ ] The number of bootstrapping rounds and the stop rule were set in advance. See [Stop before model collapse](./synthetic-data.md#stop-before-model-collapse).
- [ ] A task-based test on a human-only test set was run. See [Task-based check](./quality-assurance-and-validation.md#task-based-check).
- [ ] No synthetic item, seed or source text reached the test set.

## Before release

The release checklist is in [Documentation, disclosure and risk](./documentation-and-risk.md#before-you-release). Use it as written.

## Template: synthetic-data supplement

Add this block to the dataset documentation next to the general [annotation guidelines](../templates/annotation-guidelines.md) and the [dataset card](../templates/dataset-card.md).

```text
Task:                     ____    Language and dialect: ____    Script: ____
Label set:                ____
Generation method:        prompt | template | self-instruct | augmentation
Generator and version:    ____    Prompt template id: ____
Example set id:           ____    (checked by: ____)
Validation done:          intrinsic [ ]  distributional [ ]  human [ ]  task-based [ ]
Known biases and limits:  ____
Real count: ____          Synthetic count: ____
Disclosure statement:     ____
```
