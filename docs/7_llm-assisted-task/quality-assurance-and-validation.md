---
ready: true
sidebar_position: 8
sidebar_label: "Quality Assurance"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.6 Quality assurance and validation of synthetic data

Validate at four levels. Skipping the last one (task-based) is the most
common and most damaging shortcut.

1.  **Intrinsic quality (native speaker required).** Fluency,
    grammaticality, coherence, label correctness, cultural
    appropriateness. Non-speakers and the generating model **cannot**
    judge this for low-resource languages.

1.  **Statistical / distributional validation.** Does synthetic data
    resemble real data where it should, and differ where you intended?
    Useful measures: label distribution, sentence-length distribution,
    vocabulary overlap and growth, n-gram diversity, near-duplicate
    rate, and distribution-distance measures (e.g., KL divergence,
    Wasserstein distance) on suitable feature representations. Treat
    these as **complements** to, not replacements for, human judgment.

1.  **Human evaluation.** Expert review on a sampled subset; compute
    agreement among reviewers as you would for any annotation task
    (Chapter 3).

1.  **Task-based (extrinsic) validation — the real test.** Train models
    on (a) real only, (b) synthetic only, (c) hybrid mixes, and evaluate
    **all** on a **held-out, fully human** test set. Report whether
    synthetic data actually improves downstream performance, by how
    much, and at what mixing ratio. If it doesn't help on human test
    data, it doesn't matter how good it looks.

:::tip[Listing 7.14 — Task-based evaluation baseline]
Trains a simple classifier and scores it on a human-only test set — the real test of synthetic data.

```python
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
vec = TfidfVectorizer().fit(train_texts)
clf = LogisticRegression(max_iter=1000).fit(vec.transform(train_texts), train_labels)
print("human-test acc:", clf.score(vec.transform(human_test_texts), human_test_labels))
```
:::


:::tip[Listing 7.7 — Near-duplicate detection]
Counts highly similar text pairs to catch redundancy within or against the real corpus.

```python
from rapidfuzz import fuzz
def near_dups(texts, thresh=90):
    return [(i,j) for i in range(len(texts)) for j in range(i+1, len(texts))
            if fuzz.ratio(texts[i], texts[j]) >= thresh]
print("near-duplicate pairs:", len(near_dups(generated)))
```
:::

:::tip[Listing 7.8 — Distributional distance check]
Compares synthetic vs. real sentence-length distributions with the Wasserstein distance.

```python
from scipy.stats import wasserstein_distance
real_len = [len(t.split()) for t in real]
syn_len  = [len(t.split()) for t in synthetic]
print("length Wasserstein:", wasserstein_distance(real_len, syn_len))
```
:::
Validation applies to **both** halves of this chapter: data the LLM
**generated** (§7.4) and labels the LLM **assisted with** (§7.5).
The four levels below apply to generated data. For LLM-assisted
*annotation*, the primary quality gate is the LLM–human agreement
check in [§7.5.1](./llm-assisted-annotation.md), and the same four
levels then apply to the resulting labelled set:

- **Intrinsic** — native speakers confirm the labels are correct.
- **Agreement** — LLM–human agreement vs. human–human agreement
  (the calibration gate), plus the human edit rate over time.
- **Distributional** — label balance and coverage vs. a human reference.
- **Task-based** — does training on the labelled set improve a model
  on a held-out, human-only test set?

:::warning[Contamination and circularity]
Never let synthetic items, their seed exemplars, or their source texts
leak into your **test set**. And never evaluate LLM-generated data
with the **same model** that generated it — that measures
self-consistency, not quality. Benchmark integrity is covered in
**Chapter 8**; coordinate with it.
:::
