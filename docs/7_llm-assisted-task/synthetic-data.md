---
ready: true
sidebar_position: 6
sidebar_label: "Synthetic Data Creation"
last_update:
  date: 2026-12-09
  author: Seid Muhie Yimam
---

# 7.4 Synthetic data creation

The objective of this section is to elaborate how synthetic item is
made. The last two sub-sections (validation and evaluation) are
summarized here and treated in full in
[§7.6](./quality-assurance-and-validation.md). Creation and
validation are two halves of the same loop. So, it is recommended to
link them. Synthetic data creation included data augmentation, fully
synthetic generation, scenario-based data generation, validation against
real-world distributions, and evaluation of synthetic data quality.

## 7.4.1 Data augmentation (paraphrasing, back-translation)

Data augmentation is a set of techniques used to increase the amount and
diversity of training data by applying label-preserving transformations
or generating synthetic examples (Feng et al., 2021; Bayer et al.,
2021).

For low-resource languages, the best practice is augmenting a small
*human* seed set is frequently safer than generating the whole data
using LLM. Start the generation from authentic language and add
controlled variety. The following are techniques used in data
augmentations.

- **Paraphrasing**: - First, a human creates a set of example data.
  These examples are then paraphrased using different words, either
  through LLM prompting or rule-based methods. The main goal of
  paraphrasing is to increase lexical and syntactic diversity while
  preserving the original label. However, in weakly supported languages,
  paraphrases may drift in meaning or style, resulting in changes to the
  intended meaning. To prevent such meaning shifts, a native speaker
  should spot-check a sample of the paraphrased data to ensure that the
  original label is preserved.
- **Back-translation**: - translate human text to a pivot language and
  back to introduce paraphrase variety. **Caveat:** for languages with
  weak MT, back-translation injects translations, drops tone marks, and
  mangles morphology. Validate a sample before trusting it.

- **Pivot / transfer augmentation** — It works as follows: start with
  task definition in the target language, generate data in a pivot
  language, transfer it into the target language using machine
  translation or LLMs, involve native speakers for adaptation, apply
  quality control, and finally produce a low-resource language dataset.
- **Lexical edits (EDA-style: synonym swap, insertion, deletion,
  swap).** Cheap and model-free. **Caveat:** naive word-level edits
  break agglutinative and tonal languages and can flip labels. Constrain
  edits and re-check labels.
- **Existing dataset translation and adoption: -** this approach reuses
  already existing annotated datasets (often in English or other
  high-resource languages) and translates them into the target language
  using machine translation or LLM-based systems. The translated dataset
  is then optionally adapted and validated by native speakers to ensure
  linguistic and cultural appropriateness. Unlike pivot-based
  augmentation, this method does not generate new examples but transfers
  existing labeled data across languages.

**Summary**

Always mix synthetic data with real data, even if you have only 100 real
examples. This can dramatically boost performance. Reserve this
technique primarily for low-resource settings where you have fewer than
1,000 real instances. To generate synthetic data effectively, match the
prompting strategy to the nature of the task (e.g., few-shot prompting
for subjective tasks such as reviews or emotion classification, and
zero-shot prompting with topic conditioning for objective tasks such as
question answering or textual entailment to avoid bias). Always
condition generation on the target label to control class distribution.
Be vigilant about label leakage, as models may inject lexical patterns
that allow downstream models to "cheat." If label leakage is detected,
rephrase the prompts or hide the labels. Crucially, ground the generated
examples in topics or domains that closely align with your target
corpus. Start with small batches and adopt an iterative workflow by
generating a limited number of examples first, evaluating the results,
and refining the prompts before scaling up. In most cases, stop
generating once you reach approximately 1,000–2,000 synthetic examples,
as additional data often provides diminishing returns. Finally, validate
everything empirically by training a small downstream model. Never
assume that a capable LLM automatically produces high-quality training
data, as its text generation ability and task-solving performance are
often unrelated( (Li et al., 2024)).

## 7.4.2 Fully synthetic generation (LLMs, simulation)

Creating items from scratch rather than transforming existing ones.

**LLM-based generation**

- **Prompt-based.** Ask the model to produce items directly (e.g.,
  "Write 10 short product reviews in Hausa, 5 positive and 5 negative,
  informal register"). Flexible, fast, hardest to control — diversity
  collapses easily.

- **Template / grammar-based.** Fill human-designed templates with slot
  values (entities, sentiments, places). More controllable, more
  *boring*, but excellent for guaranteeing label balance and structural
  correctness in low-resource settings. Often the safest starting point.

- **Self-instruct / bootstrapping.** Start from a small human seed set;
  have the model generate new instructions/examples; filter; add
  accepted items back to the pool; repeat. Powerful but **prone to drift
  and mode collapse** — each round can amplify the model's biases. Cap
  rounds and re-inject human data.

- **Controlled generation.** Constrain outputs to a label schema,
  length, or format (e.g., force exactly one named entity per sentence).
  Reduces post-hoc cleaning.

:::tip[Listing 7.1 — Prompt-based generation with an open-weights model]
Loads a Hugging Face model and generates labelled examples directly from a prompt.

```python
from transformers import pipeline
gen = pipeline("text-generation", model="google/gemma-2-2b-it", device_map="auto")
prompt = "Write 5 short positive product reviews in Hausa, informal register:\n"
out = gen(prompt, max_new_tokens=256, do_sample=True, temperature=0.7)
print(out[0]["generated_text"])
```
:::

:::tip[Listing 7.5 — Back-translation through a pivot language]
Round-trips text via English to produce paraphrase variety (validate a sample before trusting it).

```python
from transformers import pipeline
to_en = pipeline("translation", model="Helsinki-NLP/opus-mt-mul-en")
to_xx = pipeline("translation", model="Helsinki-NLP/opus-mt-en-mul")
en = to_en("Ina son wannan abincin.")[0]["translation_text"]
print(to_xx(en)[0]["translation_text"])
```
:::
**Simulation / rule-based generation**

- Generate data from an explicit model of the domain rather than from an
  LLM: hand-written grammars and finite-state morphology, lexicon-driven
  sentence builders, programmatic label assignment, or rule systems that
  compose known-valid structures. **Strengths:** fully transparent,
  reproducible, label-correct by construction, no API cost, and no
  dependence on the LLM's (often poor) coverage of the language.
  **Limits:** narrow and repetitive unless carefully designed; best
  combined with LLM or human variety to avoid an artificial, templated
  feel. For very low-resource languages where no LLM is reliable, a
  linguist-built rule/simulation pipeline is sometimes the *only*
  trustworthy way to generate at scale.

**Task-specific notes**

- **Text classification** — generate to *balance* minority classes; for
  multi-label, check that label co-occurrence is realistic; for
  hierarchical labels, enforce parent–child consistency.

- **NER** — template-based generation with a curated, **locally relevant
  entity list** (African names, places, organisations) beats free
  generation, which defaults to Western entities. Verify span boundaries
  by hand.

- **QA / instruction data** — self-instruct works but must be grounded
  in real, locally relevant source text to avoid hallucinated "facts."

:::danger[Synthetic monoculture]
Generating everything from a **single LLM** bakes that model's biases,
register, and dialect defaults into your dataset and **flattens
linguistic diversity** — the opposite of what African NLP needs.
Symptoms: repetitive sentence templates, a narrow vocabulary, one
"standard" dialect crowding out others, the same handful of names and
places. Counter it by measuring diversity (type–token ratio,
distinct-n, near-duplicate rate) against a human reference, varying
prompts/exemplars/regions/registers on purpose, deduplicating
aggressively (Chapter 4), and re-injecting authentic human data every
bootstrapping round.
:::tip[Listing 7.6 — Distinct-n diversity]
Measures n-gram variety to detect the monoculture/collapse symptom of repetitive output.

```python
def distinct_n(texts, n=2):
    g = [tuple(t.split()[i:i+n]) for t in texts for i in range(len(t.split())-n+1)]
    return len(set(g)) / max(len(g), 1)
print("distinct-2:", distinct_n(generated))
```
:::
:::

:::danger[Model collapse — how many loops before it fails]
When a generator is trained, or a dataset is grown, **repeatedly on
its own output**, quality degrades generation after generation: the
**tails of the distribution disappear first** (rare words, minority
dialects, uncommon classes), variety shrinks, and errors compound
until the output converges to bland, repetitive, low-information text.
This is **model collapse** (Shumailov et al., *Nature*, 2024).

For African NLP this is especially dangerous, because the tails —
minority dialects, code-switching, rare named entities — are exactly
what we are trying to preserve, and they are the first thing to
vanish.

**Practical rules for any bootstrapping / self-instruct loop:**

- **Never train generation *N* purely on the synthetic output of
  generation *N−1*.** Pure recursion (0% real data) collapses fastest.

- **Re-inject real human data every round.** Keeping a substantial share
  of authentic data in the mix delays or prevents collapse; the more
  real data, the safer.

- **There is no magic number, but stay shallow.** In practice, keep
  loops to roughly **1–3 rounds**, and treat each additional round as
  needing fresh justification rather than being free.

- **Stop the loop when you see any of these failure signals:** diversity
  metrics dropping (falling type–token ratio / distinct-n),
  near-duplicate rate rising, rare classes or dialects disappearing from
  the output, or downstream performance on the **human-only test set**
  plateauing or declining. Re-validate
  ([§7.6](./quality-assurance-and-validation.md)) after *every*
  round, not just at the end.
:::

## 7.4.3 Scenario-based data generation

Deliberately construct data for **specific situations the model must
handle** rather than sampling whatever is easy to produce. Define target
scenarios first — rare events, adversarial or edge cases, particular
demographics, dialects, code-switching patterns, or domains the real
corpus under-represents — then generate (by template, LLM, or
simulation) to fill exactly those cells. This is how you cover the long
tail and stress-test a system, and it pairs naturally with class
balancing. Have native speakers confirm that each scenario is realistic
and not a stereotype of the situation.

:::note[Is scenario creation generation or annotation?]
**Creating** the scenario items belongs here in generation (§7.4).
When you then let an **LLM choose an option** for each scenario — pick
a policy, select a multiple-choice answer, decide a label — that
selection step is **LLM-assisted annotation**
([§7.5](./llm-assisted-annotation.md)) and must pass the
calibration gate before you trust it. Keep the two steps, and their
provenance tags, separate.
:::

### Ranking and preference data (a related case)

A common scenario variant is **ranking / preference data**: presenting
two or more candidate responses and recording which is better (the kind
of judgement shown in AfriAnnotate's *LLM Evaluation* and *ranking*
views). The candidates can be **generated** (§7.4), but the **ranking
itself is an annotation task** — and "LLM-as-judge" ranking inherits all
the cautions of [§7.5](./llm-assisted-annotation.md): it is
unreliable in poorly-covered languages and must be calibrated against
human rankings before use. For subjective or culturally grounded
preferences, prefer human rankers.

:::note[Out of scope: multimodal data]
This chapter covers **text**. Generating or LLM-annotating **speech,
image, or speech–text** data (e.g., synthetic ASR or TTS data) is
**out of scope here** — see **Chapter 5 (Modality-Specific Task
Design)**. The same principles transfer (calibration, validation,
provenance, disclosure, anti-collapse), but the techniques and quality
metrics differ.
:::

## 7.4.4 Validation against real-world distributions

Synthetic data should resemble real data where it should and differ only
where you intended. Check label distribution, sentence-length
distribution, vocabulary overlap and growth, n-gram diversity, and
near-duplicate rate against a real reference set, and use
distribution-distance measures (KL divergence, Wasserstein distance) on
suitable representations. These are **complements** to, not substitutes
for, native-speaker judgment. Full treatment in [§7.6, level
2](./quality-assurance-and-validation.md).

## 7.4.5 Evaluation of synthetic data quality

The real test is **extrinsic**: does a model trained with the synthetic
data improve on a held-out, fully human test set? Combine that with
intrinsic native-speaker review and the distributional checks above. The
complete four-level protocol — intrinsic, distributional, human, and
task-based — is in [§7.6](./quality-assurance-and-validation.md).
