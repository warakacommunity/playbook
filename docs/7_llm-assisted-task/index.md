---
ready: true
sidebar_position: 1
sidebar_label: "Overview"
last_update:
  date: 2026-12-09
  author: Seid Muhie Yimam
---

# LLM-Assisted and Synthetic Data Generation


The chapter is organized into five components, following the order in which the work is actually carried out.
: ![5 comepenents of the chapter ](./images/chapter_flow_pipeline.png)

> **Reading note.** This chapter is long because it is meant to be used,
> not read once. If you only have five minutes, read
> [§7.1 Core Principles](./core-principles.md) and the
> [decision rule](./core-principles.md#when-to-use-and-when-not-to-use),
> then jump to the [checklists](./checklists-and-templates.md).




| #  | Component                 | Actions to be taken | What you do here                                                                                                                                                                                                                                                                                                                                                                   |
|-----|---------------------------|-------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| A   | **Getting oriented**      | *Decide*    | Should you use LLM-generated or synthetic data at all, and where does it fit within the data development process? Does the situation justify the need to generate synthetic data? Can LLMs be used effectively for data annotation? Is there a way to justify the procedure to ensure that LLM-generated and LLM-annotated data are implemented with sufficient quality assurance? |
| B   | **Generating data**       | *Make*      | Is there a way to choose the right model, create synthetic data, and use LLMs to assist annotation. ([§7.3](./selecting-an-llm.md)–[§7.5](./llm-assisted-annotation.md))                                                                                                                                                                          |
| C   | **Trusting the data**     | *Check*     | Validate quality, audit bias, protect privacy. ([§7.6](./quality-assurance-and-validation.md)–[§7.8](./privacy-and-security.md))                                                                                                                                                                                                                               |
| D   | **Releasing responsibly** | *Ship*      | Document, disclose, govern, and manage risk. ([§7.9](./documentation-and-governance.md)–[§7.10](./risk-management.md))                                                                                                                                                                                                                                |
| E   | **Apply it**              | *Do*        | A worked example, ready-to-use checklists, and open problems. ([§7.11](./african-low-resource-guidance.md)–[§7.14](./open-challenges.md))                                                                                                                                                                                                              |

The flow is simply: **Decide → Make → Check → Ship → Do.**

## Reviewing drafts without rubber-stamping

An LLM draft on the screen pulls the reviewer toward accepting it, so a reviewer can approve errors without noticing. Guard against this in three ways: have a qualified native speaker correct every draft rather than skim it, label a sample from scratch with no draft shown and compare it with the reviewed drafts, and track the human edit rate as a live signal. The calibration gate, prompt checks and record-keeping are in [§7.5 LLM-assisted annotation](./llm-assisted-annotation.md); for drafts from any model, see [Model-Assisted Annotation](../3_annotation-design/model-assisted-annotation.md#treat-drafts-as-drafts).
