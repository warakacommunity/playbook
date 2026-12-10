---
ready: true
title: Introduction
sidebar_label: Introduction
last_update:
  date: 2026-12-10
  author: AfriPlaybook contributors
---

# Introduction

Large language models (LLMs) have made it cheap to produce text that looks like data. They have not made it cheap to produce text that is correct, representative and safe for a given African language and context. Benchmarks show the gap: models that do well in English fall well behind on many African languages ([Ojo et al., 2025](../references.md#afrobench); [Adelani et al., 2024](../references.md#irokobench-2024)). That gap is where most projects go wrong.

For that reason this chapter is not organised around the question "How do I generate synthetic data?" It asks a harder one: how do we bring LLM-generated data into a careful, human-centred and evaluation-driven pipeline? Generation is one step. What makes the data trustworthy, or harmful, is everything around it: choosing the model, validating the output, having native speakers check it, and documenting what was done.

## What this chapter covers

- Using LLMs to **generate** new training or evaluation data, with prompts, templates or a small seed set.
- Using LLMs to **assist annotation** by drafting labels that people then review.
- **Augmentation** that works in low-resource settings, such as back-translation, and how it fails for morphologically rich and tonal languages.
- The **quality checks, bias audits and documentation** that synthetic and LLM-assisted data need.

## What it does not cover

Other chapters already cover these topics, and this one links to them instead of repeating them:

- Collecting data from communities, consent and ownership: see [Data Collection](../2_data-collection/0_Overview.md) and [Legal, consent and community IP](../legal-consent/index.md).
- Annotation guidelines, agreement and managing annotators: see [Annotation Design](../3_annotation-design/annotation-task-design.md).
- General data-quality checks: see [Data Quality](../4_data-quality/index.md).
- Building benchmarks and preventing contamination: see [Data integrity](../8_model-building/data-integrity.md).
- Safety-critical systems that act on their own. Synthetic data for those needs controls beyond this playbook.

## Who this is for

Researchers, students, practitioners and policymakers who build datasets for African languages. The advice assumes real constraints: little compute, small budgets for paid APIs, unreliable connections and a small pool of expert speakers for each language.
