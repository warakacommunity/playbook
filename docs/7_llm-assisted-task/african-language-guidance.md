---
ready: true
title: Working in African languages
sidebar_label: African languages
last_update:
  date: 2026-12-18
  author: Kedir Yassin Hussen
---

# Working in African languages

The earlier pages cover the method. This page pulls together what changes when the language is low-resource, with a pointer to the page that explains each point. It adds no new rules.

:::tip[Key points]

- Test the specific model on the specific language. Results for one language do not carry over to another.
- Spend scarce expert time on calibration, edge cases and disagreements, not on checking what the model already gets right.
- Plan for weak connections and small budgets from the start.
- Communities decide how they are represented.

:::

## The hard realities

- **Coverage is uneven.** Model quality varies a great deal across African languages ([Ojo et al., 2025](../references.md#afrobench)). Do not generalise from a well-served language to a lower-resource one. Run the check in [LLM-assisted annotation](./llm-assisted-annotation.md#check-the-model-before-you-pre-label) on your own language and model.
- **Scripts and tone marks matter.** A model that drops or changes diacritics can change meaning without any error message. Check script and tone handling when you [select the model](./selecting-an-llm.md#selection-criteria), and state both in the prompt.
- **Tokenization costs more.** The same sentence can need many more tokens in your language than in English, which raises cost and can lower quality. The function in [Selecting an LLM](./selecting-an-llm.md#selection-criteria) measures it for your own language. An open model you run yourself may be cheaper and keeps the text in the community. See [Open or proprietary](./selecting-an-llm.md#open-or-proprietary-and-keeping-runs-reproducible).
- **Expert pools are small.** Use active learning to choose what people label next, as described in [Choose what to label next](../3_annotation-design/model-assisted-annotation.md#choose-what-to-label-next-active-learning). Native-speaker time should go where the model is unsure or wrong.
- **Connectivity is uneven.** Design the pipeline to batch work and sync later, not to assume an always-on connection. Running a model locally helps. For limited budgets, see [Compute-poor training and evaluation](../compute-poor/index.md).
- **Code-switching is normal.** Most models smooth it away unless told otherwise. Decide on purpose whether to generate and label code-switched text, and write that decision into the prompt and the guidelines.
- **Very low-resource languages may fall outside what a model can do.** Where it barely knows the language, lean on human-led, template-based and seed-based methods, and consider [cross-language transfer](../cross-language-transfer/index.md) and the [long-tail language guidance](../long-tail-language/index.md) before generation.

## People and ownership

- **Communities decide representation.** See [community ownership and self-determination](../data-governance/index.md#community-ownership-and-self-determination).
- **Pay and credit contributors fairly.** Annotators, validators and language leads do real work. See [benefit-sharing and credit](../data-governance/index.md#benefit-sharing-and-credit).
- **Keep evaluation sets away from the model.** Flagship benchmarks must stay out of prompts and training mixes. See [Data Integrity](../8_model-building/data-integrity.md#watch-for-benchmark-overlap).

For worked projects in African languages, see the [case studies](../case-studies/index.md).
