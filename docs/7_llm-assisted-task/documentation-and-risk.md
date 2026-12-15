---
ready: true
title: Documentation, disclosure and risk
sidebar_label: Documentation and risk
last_update:
  date: 2026-12-15
  author: Kedir Yassin Hussen
---

# Documentation, disclosure and risk

Documentation is what makes LLM-made data trustworthy and not just available. The general standards live in [Documentation](../6_documentation/documentation.md), and release steps are in [Release](../9_dataset-lifecycle/release.md). This page adds what is specific to LLM-assisted data and then lists the failure modes to check before a release.

:::tip[Key points]

- Mark which records are synthetic or LLM-assisted, and say how each was made.
- Report the real and synthetic counts from your data, not from memory.
- Check the legal duties to disclose machine-made content in the places where you release.
- Run the risk table before a large generation run and again before release.

:::

## Document what the LLM did

Use a [datasheet, data statement and model card](../6_documentation/documentation.md#use-a-standard-do-not-invent-one) ([Gebru et al., 2021](../references.md#gebru-2021); [Mitchell et al., 2019](../references.md#mitchell-2019)). Then add a short supplement for the LLM part:

- **Which part is synthetic or LLM-labelled,** and which part is human-written.
- **The model and version** that generated or labelled it, and where it ran.
- **The prompts and example items,** with the sampling settings.
- **Validation results,** including the task-based check from [Quality assurance and validation](./quality-assurance-and-validation.md).
- **Known biases and limits,** including the ones found in the [bias audit](./bias-and-privacy.md#bias-and-cultural-representation).
- **The real-to-synthetic ratio.**

Keep one record per item that says how it was made. The fields are in [Record what the model did](../3_annotation-design/model-assisted-annotation.md#record-what-the-model-did). Carry them through to the release so that anyone can train with or without the synthetic part.

## Disclose machine-made content

Label synthetic and machine-assisted content clearly at release. Some laws also require it. The EU AI Act, for example, sets duties to mark the outputs of generative systems as machine-generated ([European Union, 2024](../references.md#eu-ai-act-2024)). Whether a rule applies to you depends on your role and your users' location, so check with the governance lead. See [Data Governance](../data-governance/index.md) and [Legal and consent](../legal-consent/index.md). The function below builds a release statement from your own counts:

```python title="disclosure.py"
def disclosure(n_synthetic, n_total, model_name):
    n_real = n_total - n_synthetic
    return (f"{n_synthetic} of {n_total} items are LLM-generated ({model_name}). "
            f"{n_real} are human-written. Each synthetic item is labelled in the data.")

if __name__ == "__main__":
    # Replace with the counts and model name from your own dataset.
    print(disclosure(n_synthetic=40, n_total=100, model_name="your-model-name"))
```

If you want a shared structure for the risk part of your documentation, the NIST AI Risk Management Framework is one public option ([NIST, 2023](../references.md#nist-ai-rmf-2023)). It is voluntary, so use it only if your institution already does.

## Risk table

Run this table before a large generation run and again before release.

| Failure mode | What it looks like | What to do |
|---|---|---|
| **Hallucination** | Fluent, confident and false content ([Ji et al., 2023](../references.md#ji-2023)). Check it closely in languages the model covers poorly | Native-speaker review. Ground generation in real source text. |
| **Label inconsistency** | The same input gets different labels across runs | Fix the model version and the label set. Run the [consistency check](./llm-assisted-annotation.md#check-consistency). |
| **Model collapse** | Quality and variety fall when data is regrown from its own output | Follow the rules in [Stop before model collapse](./synthetic-data.md#stop-before-model-collapse). |
| **Bias amplification** | Stereotypes harden in generated classes | Run the [bias audit](./bias-and-privacy.md#bias-and-cultural-representation) with native speakers. |
| **Contamination** | Synthetic items or their seeds leak into the test set | Keep the test set human-made. See [Data Integrity](../8_model-building/data-integrity.md#watch-for-benchmark-overlap). |
| **Privacy leakage** | Personal or copied text appears in generated data | Redact inputs and run the leak scan on outputs. See [Bias, representation and privacy](./bias-and-privacy.md#privacy). |
| **Displacement** | Synthetic data quietly replaces community data collection | Treat synthetic data as a supplement. Keep human collection central, as in the [core principles](./core-principles.md). |

## Before you release

- Every synthetic or LLM-labelled record is marked, with how it was made.
- The documentation lists the model, prompts, validation results, known biases and counts.
- A native speaker has reviewed a sample, and the review is recorded.
- The test set is entirely human-made.
- Personal data has been removed from inputs, and outputs have been scanned.
- The licence and the generating model's terms of use allow this release.
