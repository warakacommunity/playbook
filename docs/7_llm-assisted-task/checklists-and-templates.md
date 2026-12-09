---
ready: true
sidebar_position: 15
sidebar_label: "Checklists & Templates"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.13 Checklists and templates

## Prompt-design checklist

- [ ] Target language **and dialect/region** specified explicitly

- [ ] Script and tone convention specified

- [ ] 3–8 native-speaker-verified few-shot exemplars included and
  versioned

- [ ] Register/tone specified (formal/informal, domain)

- [ ] Label schema stated unambiguously

- [ ] Local entities/names/topics seeded (avoid Western defaults)

- [ ] Sampling params + seed + model version logged

## LLM-assisted annotation calibration checklist

- [ ] Human-gold calibration sample created (size adequate for rare
  classes)

- [ ] LLM–human agreement computed with the same metric as human–human

- [ ] Decision made: pre-label vs. candidate-only, based on the gate

- [ ] Confidence-based routing configured

- [ ] Human edit-rate monitored over time

## Synthetic-data validation checklist

- [ ] Native-speaker intrinsic review done (not by the generating model)

- [ ] Distributional checks (labels, length, vocabulary, duplicates) vs.
  real data

- [ ] Diversity metrics computed; monoculture symptoms checked

- [ ] Deduplicated against the real corpus (incl. near-duplicates)

- [ ] **Task-based** evaluation on a human-only test set completed

- [ ] No synthetic/seed/source leakage into the test set

## Release & disclosure checklist

- [ ] Per-item provenance present

- [ ] Datasheet + synthetic-data supplement written

- [ ] Model/prompt cards attached

- [ ] Synthetic/assisted content clearly disclosed

- [ ] Privacy/PII and leakage checks passed

- [ ] Governance alignment noted (NIST AI RMF / OECD / ISO 23894 / EU AI
  Act)

- [ ] Licence, ownership, versioning set (Ch.6, Ch.9)

## Annotation-guideline template (synthetic supplement)

    Task: ____  Language/Dialect: ____  Script: ____
    Label schema: ____
    Generation method: [prompt | template | self-instruct | augmentation]
    Generator model + version: ____   Prompt template id: ____
    Few-shot exemplar set id (verified by Language Lead): ____
    Validation: intrinsic ☐  distributional ☐  human ☐  task-based ☐
    Known biases / limitations: ____
    Real : synthetic ratio: ____   Disclosure statement: ____
