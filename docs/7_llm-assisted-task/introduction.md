---
ready: true
sidebar_position: 2
sidebar_label: "Introduction"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# Introduction and scope
The introduction is summarize in the diagram below. ![Introduction](./images/chapter7_intro_diagram.png)
Large language models (LLMs) are used in different parts of data creation pipelines. LLMs have made it inexpensive to produce text that *looks* like data. However, they have not made it inexpensive to produce text that is **correct, representative, and safe** for a given African language and in African context ([AfroBench](https://arxiv.org/abs/2311.07978)). The gap between these two aspects is exactly where most projects fail. The main focus of this chapter is to ensure that the methodology we follow for data generation and annotation assistance is sound.

Therefore, this chapter is not organized around the question, "How do I generate synthetic data?" Instead, it is organized around a more nuanced question: “How do we responsibly integrate LLM-generated data into a rigorous, human-centered, and evaluation-driven machine learning pipeline?”

Generating data is only one step in the process. What makes that data trustworthy or potentially harmful is everything surrounding the generation step. This includes model selection, output validation, verification by native speakers and domain experts, documentation of the results, and adherence to established procedures for documenting the entire process.

**This chapter covers**

- Using LLMs to **generate** new training/evaluation data (prompt-based,
  template-based, self-instruct/bootstrapping, controlled generation).
- Using LLMs to **assist annotation** (pre-labelling, confidence
  scoring, active learning), with humans in the loop.
- Data **augmentation** techniques that are realistic in low-resource
  settings (back-translation, pivoting, lexical/EDA-style edits) and
  their failure modes for morphologically rich and tonal languages.
- **Quality assurance, bias, privacy, documentation, and governance**
  specific to synthetic and LLM-assisted data.

**This chapter does *not* cover**

- General data collection from communities, consent, and curation → see
  **Chapter 2 (Data Collection, Curation, and Governance)**.

- Annotation guideline design, inter-annotator agreement, and workforce
  management → see **Chapter 3**.

- Generic data-quality validation → see **Chapter 4**.

- Benchmark construction and contamination → see **Chapter 8
  (Evaluation, Benchmarking, and Data Integrity)**.

- High-risk autonomous systems and safety-critical deployment. Synthetic
  data for such systems requires controls beyond this playbook.

**Who this is for.** Researchers, student contributors, industry
practitioners, and policymakers building datasets for African language.
In addition it includes teams operating under real constraints: limited
compute, paid API budgets measured in tens of dollars, intermittent
connectivity, and small expert pools per language.
