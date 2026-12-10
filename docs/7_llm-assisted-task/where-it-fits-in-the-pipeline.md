---
ready: true
title: Where it fits in the pipeline
sidebar_label: Where it fits
last_update:
  date: 2026-12-10
  author: AfriPlaybook contributors
---

# Where it fits in the pipeline

Synthetic generation and LLM-assisted annotation are two different activities. They plug into different points of the standard playbook pipeline, so keep them separate in your plan and in your metadata.

- **Generation** creates new items, meaning text and candidate labels, from prompts, templates or a seed set.
- **Assisted annotation** takes existing items and produces candidate labels for people to confirm or correct.

You can use one, the other, or both. Each step below also lists a question to answer before moving on.

1. **Task definition and real data collection.** Decide what the dataset is for, then collect authentic human data first ([Data Collection](../2_data-collection/0_Overview.md)). *Do you have a reason to use an LLM at all?* See the [decision rule](./core-principles.md#when-to-use-and-when-not-to-use).
2. **Choose and configure the model.** *Does the model handle your language well enough?* Test it with native speakers before you commit.
3. **Generate data, or pre-label existing data.** Keep generation and pre-labelling as separate steps with separate records.
4. **Clean and deduplicate.** Remove errors and near-duplicates, including copies of the real data.
5. **Human validation.** Native speakers check the data ([Annotation Design](../3_annotation-design/annotation-task-design.md), [Data Quality](../4_data-quality/index.md)). *Do the LLM's labels agree with human labels well enough to rely on them?*
6. **Quality and contamination checks.** Confirm that quality holds and that no test data has leaked in ([Data integrity](../8_model-building/data-integrity.md)).
7. **Train a model.**
8. **Evaluate on a test set made only by people.** *Does the model trained on this data beat the baseline?* If it does not, the synthetic data has not earned its place.
9. **Document and disclose.** Record what was synthetic and what was human, then release ([Documentation](../6_documentation/documentation.md)).

A step that fails its question sends the work back to people, to a fix, or to a stop. It never carries on by default.
