---
ready: true
title: Open challenges
sidebar_label: Open challenges
last_update:
  date: 2026-12-18
  author: Kedir Yassin Hussen
---

# Open challenges

These are questions the field has not settled. Treat the advice in this chapter as the current best practice, and expect it to change.

- **Measuring quality.** Task-based tests on a human-made test set are the most reliable check we have, but they need that test set, which low-resource languages often lack. Cheaper and agreed measures of synthetic-data quality for these languages are still missing.
- **Cultural alignment.** Generators drift toward dominant-culture framings, and models are weaker in many African languages ([Ojo et al., 2025](../references.md#afrobench)). Making generation faithful to African contexts, dialects and code-switching is unsolved.
- **Subjective and culturally grounded tasks.** Models trained on synthetic data do worse as a task becomes more subjective ([Li et al., 2023](../references.md#li-2023-synthetic)). Sentiment, emotion and offence are the cases where synthetic data is least safe, and they are also the ones many projects want.
- **Detecting collapse.** Repeated regrowth from model output loses rare content first ([Shumailov et al., 2024](../references.md#shumailov-2024)). Better ways to notice this early, across rounds of bootstrapping, would help.
- **Provenance and marking.** Some rules already require machine-generated content to be marked ([European Union, 2024](../references.md#eu-ai-act-2024)). Reliable ways to mark and trace synthetic text, and to keep the mark when text is copied or edited, are still being worked out.
- **Multi-label and hierarchical data.** Keeping label combinations realistic and parent and child labels consistent at scale is hard to generate and hard to check.
- **The lowest-resource languages.** Where a model barely knows the language, current methods break down. Human-led, template-based and seed-based approaches may matter more than generation. See [Working in African languages](./african-language-guidance.md).

If you test an idea on one of these, a [case study](../case-studies/index.md) is a good way to share what you found.
