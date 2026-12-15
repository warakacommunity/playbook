---
ready: true
title: Quality assurance and validation
sidebar_label: Quality assurance
last_update:
  date: 2026-12-15
  author: Kedir Yassin Hussen
---

# Quality assurance and validation

Synthetic data and LLM-assisted labels look fine at a glance, and that is the danger. This page gives a short protocol to check them before they reach a training set. It applies to generated text from [Synthetic data creation](./synthetic-data.md) and to labelled sets from [LLM-assisted annotation](./llm-assisted-annotation.md).

General quality practice lives in other chapters, so this page does not repeat it. For agreement scores and how to read them, see [Data Quality](../4_data-quality/index.md#measure-inter-annotator-agreement). For hand audits, see [Audit and spot-check by hand](../4_data-quality/index.md#audit-and-spot-check-by-hand).

:::tip[Key points]

- Check at four levels: intrinsic, distributional, human and task-based.
- Task-based validation is the real test, and it is the one most often skipped.
- Statistical checks support human judgment and never replace it.
- The generating model must never be the judge of its own output.

:::

## The four levels

1. **Intrinsic quality.** Fluency, grammar, coherence, label correctness and cultural fit. A native speaker has to judge this. Non-speakers cannot, and neither can the generating model in a low-resource language.
2. **Distributional checks.** Does the synthetic data look like real data where it should, and differ where you meant it to? Compare label balance, length, vocabulary overlap, n-gram diversity and near-duplicate rate.
3. **Human evaluation.** Qualified reviewers score a sample. Measure how much the reviewers agree with each other, as for any annotation task, using [Data Quality](../4_data-quality/index.md#measure-inter-annotator-agreement).
4. **Task-based (extrinsic) checks.** Train models on real data only, on synthetic data only, and on mixes. Test them all on a human-written test set that no synthetic item touched. If synthetic data does not help there, it does not matter how good it looks.

For LLM-assisted labels, the first gate is the agreement check in [LLM-assisted annotation](./llm-assisted-annotation.md#check-the-model-before-you-pre-label). The four levels then apply to the labelled set as well.

## Distributional checks

The checks on [Synthetic data creation](./synthetic-data.md#validate-or-do-not-ship) cover length, vocabulary overlap and label balance. Two more are useful: near-duplicates and a distance between length distributions. Choose the thresholds yourself from a small human-checked sample, and record them with the dataset.

```python title="distribution_checks.py"
from rapidfuzz import fuzz
from scipy.stats import wasserstein_distance

def near_duplicates(texts, threshold):
    """Return index pairs whose similarity (0 to 100) is at least threshold."""
    pairs = []
    for i in range(len(texts)):
        for j in range(i + 1, len(texts)):
            if fuzz.ratio(texts[i], texts[j]) >= threshold:
                pairs.append((i, j))
    return pairs

def length_distance(real_texts, synth_texts):
    """Distance between the two sentence-length distributions. 0 means identical."""
    real_len = [len(t.split()) for t in real_texts]
    synth_len = [len(t.split()) for t in synth_texts]
    return wasserstein_distance(real_len, synth_len)

if __name__ == "__main__":
    # Replace these lists with your own data. They only show the expected shape.
    real_texts = ["the soup was cold", "we ate late tonight", "the staff were kind"]
    synth_texts = ["the soup was hot", "the soup was hot today", "we ate early"]
    threshold = 80   # tune on a sample you have checked by hand
    print("near-duplicate pairs:", near_duplicates(synth_texts, threshold))
    print("length distance:     ", round(length_distance(real_texts, synth_texts), 3))
```

A large near-duplicate count means the generator is repeating itself. A large length distance means it writes in a different register from real speakers. Both are signs to fix the prompt, not to ship. The pair loop is fine for a few thousand items. For larger sets, use a library that indexes the text first.

## Task-based check

Build one human-written test set and keep it fixed. Then compare training sets on it. Report each result separately, including how much real and synthetic data went into each run, so a reader can see what the synthetic part added.

```python title="task_based_check.py"
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression

def score(train_texts, train_labels, test_texts, test_labels):
    """Train a simple classifier and return its accuracy on the human test set."""
    vectorizer = TfidfVectorizer().fit(train_texts)
    model = LogisticRegression(max_iter=1000)
    model.fit(vectorizer.transform(train_texts), train_labels)
    return model.score(vectorizer.transform(test_texts), test_labels)

if __name__ == "__main__":
    # Replace with your data. These tiny lists only show the expected shape.
    real_texts = ["great food", "lovely staff", "bad service", "cold soup"]
    real_labels = ["pos", "pos", "neg", "neg"]
    synth_texts = ["tasty meal", "kind waiter", "rude waiter", "awful meal"]
    synth_labels = ["pos", "pos", "neg", "neg"]
    test_texts = ["good meal", "terrible service"]    # written by people only
    test_labels = ["pos", "neg"]

    runs = {
        "real only": (real_texts, real_labels),
        "synthetic only": (synth_texts, synth_labels),
        "real + synthetic": (real_texts + synth_texts, real_labels + synth_labels),
    }
    for name, (texts, labels) in runs.items():
        print(f"{name:18s}", round(score(texts, labels, test_texts, test_labels), 3))
```

A simple baseline is enough to show whether the data helps. If the mix scores no better than real data alone, the synthetic part is not earning its place. Repeat the runs with different random seeds when the test set is small, and report the spread.

:::warning[Contamination and circularity]

Never let synthetic items, their seed examples or their source texts leak into the test set. Never judge LLM-generated data with the same model that made it, because that measures self-consistency and not quality. Benchmark integrity is covered in [Data Integrity](../8_model-building/data-integrity.md#watch-for-benchmark-overlap) and [LLM contamination](../8_model-building/data-integrity.md#guard-against-llm-contamination). Follow it here.

:::

## Before you accept a batch

- A native speaker has read a sample and recorded what they found.
- Distributional checks ran against a real reference, with the thresholds written down.
- Reviewer agreement was measured and reported.
- A task-based run on a human-only test set shows the data helps.
- Every synthetic record is marked as such, as described in [Label and document what is synthetic](./synthetic-data.md#label-and-document-what-is-synthetic).
