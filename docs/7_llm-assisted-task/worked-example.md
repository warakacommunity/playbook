---
ready: true
title: Worked example
sidebar_label: Worked example
last_update:
  date: 2026-12-18
  author: Kedir Yassin Hussen
---

# Worked example

This page follows one small project from start to finish and shows where each earlier page applies. It uses no fixed sizes, because the right sizes depend on your language and task.

**The project.** You want a sentiment dataset for a language variety that has only a small human-labelled set. Most of those examples are neutral, so the positive and negative classes are thin.

## The steps

1. **Check the model first.** Native speakers label a held-out sample. Run the candidate LLM on it. Compare LLM-to-human agreement with human-to-human agreement, as in [Check the model before you pre-label](./llm-assisted-annotation.md#check-the-model-before-you-pre-label). If the model fails, stop and use another model or plain human annotation.
2. **If it passes, pre-label.** Let the LLM draft labels for a fresh batch. Send items the model is sure about to a quick human spot-check, and send the rest to full human annotation. Review drafts as described in [Reviewing drafts without rubber-stamping](./index.md#reviewing-drafts-without-rubber-stamping).
3. **Balance the classes if you need to.** Write templates with native-speaker-checked examples and local names and places, and generate extra positive and negative items. Mark each one as synthetic. See [Synthetic data creation](./synthetic-data.md).
4. **Clean.** Remove near-duplicates, within the synthetic set and against the real data. See the [distributional checks](./quality-assurance-and-validation.md#distributional-checks).
5. **Validate at four levels.** A native speaker reads a sample, distribution checks compare synthetic with real data, reviewers are compared with each other, and a task-based run uses a human-only test set. See [Quality assurance and validation](./quality-assurance-and-validation.md).
6. **Pick the mix by experiment.** Train on real data only, synthetic only, and several mixes. Evaluate every run on the same human-only test set and keep the mix that wins. The function below runs that comparison.
7. **Document and disclose.** Fill in the datasheet and the synthetic supplement, keep a record for each item, and state the real and synthetic counts. See [Documentation, disclosure and risk](./documentation-and-risk.md).
8. **Release.** Use the project's licence and governance rules, and version the dataset. See [Release](../9_dataset-lifecycle/release.md).

## Step 6 in code

The function trains on each mix and scores it on the same human-only test set. It takes the scoring function from the [task-based check](./quality-assurance-and-validation.md#task-based-check), so define that first.

```python title="pick_mix.py"
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression

def score(train_texts, train_labels, test_texts, test_labels):
    vectorizer = TfidfVectorizer().fit(train_texts)
    model = LogisticRegression(max_iter=1000)
    model.fit(vectorizer.transform(train_texts), train_labels)
    return model.score(vectorizer.transform(test_texts), test_labels)

def pick_mix(real, synth, test, synth_shares):
    """real, synth and test are lists of (text, label) pairs.
    synth_shares are the fractions of synthetic data to try, from 0 up to below 1.
    Returns the best share and all scores."""
    test_texts, test_labels = zip(*test)
    results = {}
    for share in synth_shares:
        n_synth = min(round(len(real) * share / (1 - share)), len(synth))
        train = real + synth[:n_synth]
        texts, labels = zip(*train)
        results[share] = score(list(texts), list(labels), list(test_texts), list(test_labels))
    best = max(results, key=results.get)
    return best, results

if __name__ == "__main__":
    # Replace with your own data. These tiny lists only show the expected shape.
    real = [("great food", "pos"), ("lovely staff", "pos"),
            ("bad service", "neg"), ("cold soup", "neg")]
    synth = [("tasty meal", "pos"), ("kind waiter", "pos"),
             ("rude waiter", "neg"), ("awful meal", "neg")]
    test = [("good meal", "pos"), ("terrible service", "neg")]   # written by people only
    shares = [0.0, 0.25, 0.5]                                     # your own choices
    best, results = pick_mix(real, synth, test, shares)
    print("results:", {k: round(v, 3) for k, v in results.items()})
    print("best synthetic share:", best)
```

Keep the test set fixed and human-made, and never let seeds or synthetic items leak into it. If several mixes score about the same, prefer the one with less synthetic data. With a small test set, repeat the runs with different random seeds and report the spread.
