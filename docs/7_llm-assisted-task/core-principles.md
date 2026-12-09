---
ready: true
sidebar_position: 3
sidebar_label: "Core Principles"
last_update:
  date: 2026-12-09
  author: AfriPlaybook contributors
---

# 7.1 Core principles

These principles are inherited from the playbook's [core
principles](https://warakacommunity.github.io/AfriPlaybook/intro/core-principles)
and sharpened for synthetic data. The principles are summarised in the following Diagram. ![The core principle is summarized in the figure below](./images/data_centric_principles.png)

1.  **Improve the data, not just the model only ("data-centric").** The
    effort pays off more when improve the *data itself*. Improve the
    quality, balance, coverage, and documentation than when you chase a
    bigger or fancier generator. In short: **better data beats a better
    model.** Synthetic data is one tool for improving the data; it is
    not a shortcut around doing the data work.

1.  **Human-in-the-loop is non-negotiable for low-resource languages.**
    An LLM's confidence in a language that it has barely encountered
    during training is not, by itself, evidence of quality.
    Native-speaker review is the source of truth, not merely a
    formality.
2.  **Fluency is not evidence of correctness**. all outputs require native-speaker verification in low-resource settings.
3.  **Every dataset item must include traceable provenance metadata or it is invalid for release.** The source of every item in the dataset
    should be clearly documented. The source may be human-written,
    LLM-generated, LLM-pre-labeled and then human-verified, or
    augmented. It is difficult and unethical to evaluate, audit, or
    retract data that cannot be traced.
4.  **Evaluate the *effect*, not the generated data.** The real impact
    of synthetic data should be evaluated based on the performance of
    the model trained using it. If a model trained with synthetic data
    performs better on a held-out, fully human-generated test set, then
    the synthetic data has demonstrated value. The goal is not to
    evaluate whether the synthetic text looks appealing, but whether it
    improves model performance and generalization.
5.  **Disclose synthetic content.** Generated and machine-assisted data
    should be clearly labeled as such upon release. This is both an
    ethical best practice and a growing regulatory expectation,
    supported by the transparency provisions of the EU AI Act.
6.  **Cultural and linguistic sovereignty.** Language is highly
    context-dependent and culturally sensitive. The communities that
    speak the language determine what is acceptable, what is sensitive,
    and how their data and dialects should be represented. Native
    speakers and experts in the language and culture are the ultimate
    authorities for verification, not the model or its vendor.

    


## When to use, and when *not* to use
When to us and when not to use is summarized as follow. ![when to use and not to use is summarized below in the digram ](./images/when_to_use_synthetic_data.png)
LLM-assisted and synthetic data are not the first option. They should be
used only when necessary to address specific bottlenecks or when no
suitable alternative exists. They are not a default first step; rather,
they should be adopted deliberately and with clear justification.

**Reasonable to use when:**

- **Bootstrapping**: - When no labeled data exists, LLMs can help create
  an initial set of examples that human annotators can review, correct,
  and gradually expand into a larger, high-quality dataset.

- **Class imbalance**: - Addressing class imbalance—when a dataset
  contains very few examples of a minority class, synthetic data can be
  used to augment the underrepresented class. The literature has shown
  that carefully generated synthetic examples can help improve class
  balance and enhance model performance on rare categories.
- **Edge-case and stress-test creation**: - Deliberately constructing
  hard, adversarial, or rare-event examples that are unlikely to appear
  in scraped data.

- **Scenario-based creation**: - Building items for specific situations
  you must cover (a policy choice, a multiple-choice decision, a
  particular dialect or domain). *Creating* the scenarios is generation
  ([§7.4.3](./synthetic-data.md)); if an LLM then *picks an
  option* for each scenario, that selection step is annotation
  ([§7.5](./llm-assisted-annotation.md)) and must pass the
  calibration gate.
- **Verified synthetic benchmark construction (structure-constrained):
  -**  
  Used when designing evaluation sets that require controlled novelty
  and contamination resistance. Human experts define the underlying
  mathematical or scientific structure, constraints, and solution space.
  LLMs may be used only for controlled instantiation or surface
  transformation of pre-defined structures (e.g., parameterization,
  obfuscation, domain shift), not for unconstrained problem generation.
  All items must have deterministic or formally verifiable ground truth
  (e.g., symbolic solvers, executable code, or closed-form validation).
  Inclusion requires calibration checks and contamination controls to
  ensure items are not retrievable variants of training data. This is
  primarily used for benchmarking generalization under structural
  novelty, not for general dataset construction.

- **Augmentation**: - It is used when a small human seed set to improve
  robustness (paraphrase, back-translation), *with* validation.

- **Pre-labelling** to speed up human annotators when, and only when,
  the LLM has been shown to agree with humans on a calibration sample
  (see [§7.5](./llm-assisted-annotation.md)).

**Avoid or proceed with extreme caution when:**

- The extent of LLM coverage for the target language is very limited. In
  such cases, the generated text may be confidently incorrect, and there
  may be no inexpensive way to detect these errors at scale.

- Building an evaluation/benchmark set **using unconstrained LLM
  generation without formal structure, verification, or contamination
  control.**

- Building an **evaluation/benchmark set**. Test data should be
  human-authored and human-verified; LLM-generated test items risk
  circularity and contamination (Chapter 8).

- The task is **subjective or culturally grounded** (emotion, sentiment,
  offence, identity). LLM defaults encode the wrong cultural frame and
  flatten dialect and register.

- The task is **safety-critical** (e.g., hate-speech moderation used for
  enforcement, medical, legal). Synthetic data can amplify bias
  precisely where the cost of error is highest.

- You cannot **verify, document, and disclose** the synthetic portion.
  If you can't trace it, don't ship it.

:::warning[The displacement risk]
:::

The main danger is not that synthetic data is low quality, but that it
can look good enough to replace real data collection. When that happens,
researchers may stop working with real communities and rely too much on
artificial data and that has negative consequences leading to model
collapse. Synthetic data should only support and extend real data
collection, not replace it or reduce engagement with the people and
languages it represents.
