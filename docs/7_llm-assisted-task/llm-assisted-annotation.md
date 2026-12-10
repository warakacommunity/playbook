---
ready: true
title: LLM-assisted annotation
sidebar_label: LLM-assisted annotation
last_update:
  date: 2026-12-10
  author: Kedir Yassin Hussen
---

# LLM-assisted annotation

Here the LLM proposes labels and people decide. The [overview](./index.md) explains the pattern and gives a pre-labelling function. [Model-Assisted Annotation](../3_annotation-design/model-assisted-annotation.md) sets the general rules for any model, including keeping drafts separate from human labels and reviewing them without rubber-stamping. This page covers only what is specific to LLMs: checking one before you use it, writing its prompt, and deciding whether it saves anything.

## Check the model before you pre-label

Measure how well the LLM agrees with your annotators before it drafts anything for them.

1. Take a gold sample that native speakers labelled from scratch, with no draft shown. Make it large enough that every class, including the rare ones, appears often enough to score.
2. Run the LLM on the same items.
3. Compute LLM-to-human agreement with the same metric you use between two humans. [Data Quality](../4_data-quality/index.md#measure-inter-annotator-agreement) explains which metric to use and how to read it.
4. Compare it with the human-to-human agreement on the same items.

Decide the pass rule before you look at the result, agree it with your language lead, and write it down. If the LLM agrees with humans clearly less than humans agree with each other, do not use it to pre-label. You can still use it to suggest candidates that people label in full.

The functions below do the three checks that matter for an LLM: agreement with humans, agreement with itself, and how often people change its drafts:

```python title="llm_checks.py"
from sklearn.metrics import cohen_kappa_score   # pip install scikit-learn

def calibration_gate(human_gold, human_second, llm_labels, min_ratio):
    """Compare LLM-human agreement with human-human agreement.
    All three lists cover the same items, in the same order.
    `min_ratio` is the pass rule your project agreed beforehand."""
    llm_k = cohen_kappa_score(human_gold, llm_labels)
    human_k = cohen_kappa_score(human_gold, human_second)
    passed = llm_k >= min_ratio * human_k
    return {"llm_kappa": llm_k, "human_kappa": human_k, "passed": passed}

def self_consistency(run1, run2):
    """Agreement between two runs of the same model on the same items."""
    return cohen_kappa_score(run1, run2)

def edit_rate(drafts, final_labels):
    """Share of drafted items that a person changed."""
    changed = sum(d != f for d, f in zip(drafts, final_labels))
    return changed / len(drafts)

if __name__ == "__main__":
    # A tiny made-up example. Use your own labels and your own pass rule.
    human_gold   = ["pos", "neg", "neu", "pos", "neg", "neu", "pos", "neg"]
    human_second = ["pos", "neg", "neu", "pos", "neu", "neu", "pos", "neg"]
    llm_labels   = ["pos", "neg", "pos", "pos", "neg", "neu", "neg", "neg"]
    llm_run2     = ["pos", "neg", "neu", "pos", "neg", "neu", "neg", "neg"]

    result = calibration_gate(human_gold, human_second, llm_labels,
                              min_ratio=0.8)  # example only: set your own
    print(result)
    print("self-consistency:", self_consistency(llm_labels, llm_run2))
    print("edit rate:", edit_rate(llm_labels, human_gold))
```

Report the pass rule with the result. The same three numbers can be rerun on every batch. A rising edit rate means the model is drifting or the data has changed, so recalibrate or stop.

## Write the prompt like a guideline

The prompt is the annotation guideline for the model, so give it the same care.

- **Use the same label definitions annotators get.** Copy them from your [annotation guidelines](../templates/annotation-guidelines.md) so the model and the people work from one definition. See [Annotation Design](../3_annotation-design/annotation-task-design.md) for how to write them.
- **State language, dialect, script and register**, and include examples that native speakers have checked ([Selecting an LLM](./selecting-an-llm.md#prompting-strategies)).
- **Fix the output format** to the label set or a short structured reply, so a program can check it.
- **Check every reply before it reaches a person.** The `prelabel` function in the [overview](./index.md#human-in-the-loop-not-human-out-of-the-loop) rejects anything outside the label set and sends that item to a person with no draft. Count how often that happens and what the replies look like. A high rate means the prompt needs work.
- **Ground generated spans and explanations in the source text.** A model can invent content that the text never contained ([Ji et al., 2023](../references.md#ji-2023)), so a person must verify anything the model added.
- **Version the prompt and its examples** and store them with the dataset.

## Check consistency

The same input can get different labels on different runs or in a different order. Fix the model version and a low temperature, shuffle the item order, and label a repeated sample twice to measure self-consistency with the function above. A model that disagrees with itself is not a reliable pre-labeller, so use it for candidates only.

## Decide with a pilot, not a guess

Pre-labelling trades money for time, and it only pays off after the model passes the check above. Otherwise you pay to generate errors that people then have to find.

Run a small pilot on the gold sample. Measure the edit rate and the time per item with and without drafts, and add the cost of the API or compute. If people change a large share of drafts, checking costs about as much as labelling from scratch, and you have added the risk of anchoring. If the edit rate is low and stable, spend the time you save on harder items, using [active learning](../3_annotation-design/model-assisted-annotation.md#choose-what-to-label-next-active-learning), and on wider native-speaker review. Repeat the pilot whenever the model, prompt, language or domain changes, because the edit rate shifts with them.

Record what the model did for every item, as set out in [Record what the model did](../3_annotation-design/model-assisted-annotation.md#record-what-the-model-did). For an LLM, also record the prompt version and the date it ran.
