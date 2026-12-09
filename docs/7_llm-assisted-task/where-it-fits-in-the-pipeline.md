---
ready: true
sidebar_position: 4
sidebar_label: "Where It Fits"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.2 Where this fits in the pipeline
Here is the summary of the LLM syntetetic data creation LLM assisted annotation. ![data creation and annotation](./images/pipeline_journey.png)
Synthetic generation and LLM-assisted annotation are **two distinct
activities** that plug into different points of the standard playbook
pipeline. Keep them separate in your head and in your metadata.

```text
Task Definition
   → Real Data Collection (Ch.2)
   → [A] Synthetic Generation  ── and/or ──  [B] LLM-Assisted Annotation
   → Cleaning & Deduplication
   → Human Validation (Ch.3, Ch.4)
   → Quality Assurance & Contamination Checks (Ch.4, Ch.8)
   → Model Training
   → Evaluation on HUMAN-only test set
   → Documentation & Disclosure (Ch.6)
```

- **[A] Generation** creates *new* items (text + candidate labels)
  from prompts, templates, or a seed set.

- **[B] Assisted annotation** takes *existing* items and produces
  *candidate* labels for humans to confirm or correct.

![The gated pipeline: stages (teal) interleaved with go/no-go gates (amber G1–G7). Pass continues the flow; a failed gate routes back to humans, a fix, or a stop.](./images/gated-pipeline.png)

*Figure 7.1 — The gated pipeline. Each ◆ gate is a go/no-go checkpoint; see the gate table in §7.10 for the question each one asks.*
