---
ready: true
title: Synthetic Data Creation
sidebar_position: 2
last_update:
  date: 2026-12-15
  author: Shamsuddeen Hassan Muhammad
---

# Synthetic Data Creation

Synthetic data is text or labels generated rather than collected, and it is a tempting answer to African data scarcity. It can genuinely help, but it is also where scarcity bites hardest. Generating good synthetic data in a language needs a model that is already good at that language, which is the thing you do not have.

:::tip[Key points]

- Prefer augmentation anchored in real data over fully synthetic generation.
- Give the model real target-language examples, then add a self-revision pass.
- Check synthetic data against real data, then have native speakers review a sample before it trains anything.
- Mark every synthetic record, and keep evaluation and test splits entirely human-made.
- Use synthetic data to supplement real data, never to replace it.

:::

## The methods, from safest to riskiest

The approaches form a spectrum:

| Method | What it does | Risk |
|---|---|---|
| **Data augmentation** | Makes new examples from real ones through paraphrasing or back-translation. | Safest, because it stays anchored to real data, though back-translation depends on a translation model that may itself be weak. |
| **Scenario-based generation** | Produces data for specific situations a real corpus under-represents. | In between. |
| **Fully synthetic generation** | An LLM writes new examples from scratch. | Most scalable and most dangerous: the model's weaknesses in the language are copied straight into the data. |

For fully synthetic generation, how you prompt the model matters. A rigorous evaluation of LLM data-generation strategies across 11 languages, with Swahili the only African one, found that combining real target-language demonstrations with LLM self-revision brought downstream performance to within about 5 F1 points of training on real data in some settings. The gap widened for lower-resource languages and was largest when the model got no target-language examples ([Anikina et al., 2025](../references.md#llm-datagen-2025)).

That winning combination, real examples first then a self-revision pass, is short to express. The function stays provider-agnostic, taking your API call as `call_llm`:

```python
REAL_EXAMPLES = [
    ("Na ji dadin fim din sosai.", "positive"),
    ("Abincin bai yi kyau ba.", "negative"),
]

def generate_then_revise(label: str, call_llm) -> str:
    shots = "\n".join(f"- ({lab}) {txt}" for txt, lab in REAL_EXAMPLES)
    draft = call_llm(
        f"Here are real Hausa examples:\n{shots}\n"
        f"Write one new, natural Hausa sentence whose sentiment is {label}."
    ).strip()
    # Self-revision: anchoring to real examples and revising is what the study
    # found narrows the gap; generation without target-language examples widens it.
    revised = call_llm(
        f"Revise this Hausa sentence to sound natural to a native speaker, "
        f"keeping its {label} sentiment. Reply with only the sentence:\n{draft}"
    ).strip()
    return revised
```

The two passes are the whole point: the real examples hold the model to the actual language, and the revision step catches the stilted phrasing a single generation produces. Neither pass removes the need to validate what comes out.

## Augmentation techniques

Augmentation applies label-preserving changes to real examples to add variety ([Feng et al., 2021](../references.md#feng-2021)). For a low-resource language it is usually safer to augment a small human seed set than to generate everything with an LLM, because every new item starts from authentic language. Mix the augmented items with the real ones and never use them alone.

- **Paraphrasing.** A person writes the seed examples. An LLM or a set of rules then rewrites them with different words, which adds lexical and sentence variety while keeping the label. In a language the model knows poorly, a paraphrase can drift in meaning or style. Have a native speaker spot-check a sample to confirm the label still holds.
- **Back-translation.** Translate a human text into a pivot language and back again to get a paraphrase. The method comes from machine translation research ([Sennrich et al., 2016](../references.md#sennrich-2016)). If the translation system is weak in your language, the round trip adds translationese, drops tone marks and mangles word forms, so validate a sample before you trust it.
- **Pivot or transfer augmentation.** Define the task in the target language, generate examples in a pivot language, translate them into the target language with machine translation or an LLM, let native speakers adapt them, then run quality control.
- **Word-level edits.** Swapping, inserting or deleting words is cheap and needs no model ([Wei and Zou, 2019](../references.md#wei-zou-2019)). Naive edits can break agglutinative and tonal languages and can flip a label, so limit the edits and re-check the labels.
- **Translating an existing dataset.** Reuse an annotated dataset from a high-resource language by translating it, then have native speakers adapt and validate it. This transfers labelled data across languages and does not create new examples.

How much synthetic data helps depends on the prompt, the task, and the quality, quantity and diversity of what you generate ([Li et al., 2024](../references.md#li-2024-datagen)). Subjective tasks are the hardest, because a model trained on synthetic data tends to do worse as subjectivity rises ([Li et al., 2023](../references.md#li-2023-synthetic)). So find the right mix by experiment on your language and task, and do not copy a ratio from another study. Practical habits:

- **Condition on the label** to control the class balance.
- **Watch for label leakage.** A generator can repeat stock phrases for each label, which lets a classifier shortcut instead of learning the task. If you find them, reword the prompt or hide the label from it.
- **Ground the items in the topics and domain of your target corpus.**
- **Start with small batches.** Generate a few, check them, fix the prompt, then scale up.
- **Stop when more data stops helping** on a test set made by people.
- **Do not assume a strong LLM makes good training data.** Writing fluent text and producing useful training data are different skills, so test the output by training a small model on it.

## Fully synthetic generation

Here the items are created from scratch and not transformed from existing ones.

- **Prompt-based.** Ask the model for items directly, for example a set of short reviews in a given language, label and register. It is flexible and fast, and the hardest to control, because variety collapses easily.
- **Template or grammar-based.** Fill human-written templates with slot values such as names, places and sentiments. It is more controllable and more repetitive, and it guarantees label balance and correct structure. It is often the safest place to start in a low-resource language.
- **Self-instruct or bootstrapping.** Start from a small human seed set. The model generates new examples, you filter them, add the accepted ones to the pool, and repeat ([Wang et al., 2023](../references.md#wang-2023-self-instruct)). It is powerful but drifts, because each round can amplify the model's biases. See the section on model collapse below.
- **Controlled generation.** Restrict the output to a label set, a length or a format, for example exactly one named entity per sentence. This reduces cleaning afterwards.

Template filling is easy to do in code and fully reproducible. The templates below are in English only to show the structure. Replace them with sentences written and checked by native speakers, and fill the slots from a local list:

```python title="template_generation.py"
import itertools

TEMPLATES = {
    "positive": ["{person} enjoyed the food in {place}."],
    "negative": ["{person} was unhappy with the food in {place}."],
}
PEOPLE = ["Amina", "Kofi"]            # use a curated, locally relevant list
PLACES = ["Kano", "Kumasi"]           # use a curated, locally relevant list

def generate(templates, people, places):
    rows = []
    for label, frames in templates.items():
        for frame, person, place in itertools.product(frames, people, places):
            rows.append({
                "text": frame.format(person=person, place=place),
                "label": label,
                "source": "template",     # mark every synthetic item
            })
    return rows

if __name__ == "__main__":
    for row in generate(TEMPLATES, PEOPLE, PLACES):
        print(row)
```

**Simulation or rule-based generation** builds data from an explicit model of the domain and not from an LLM. Examples are hand-written grammars, morphology rules, lexicon-driven sentence builders and programmatic labels. It is transparent, repeatable, correct by construction, free of API costs, and independent of the LLM's coverage of the language. It is also narrow and repetitive unless carefully designed, so combine it with human or LLM variety. For very low-resource languages where no LLM is reliable, a pipeline built by a linguist is sometimes the only trustworthy way to generate at scale.

**Notes by task**

- **Text classification.** Generate to balance minority classes. For multi-label data, check that label combinations look realistic. For hierarchical labels, keep parent and child labels consistent.
- **Named entity recognition.** Templates with a curated list of local names, places and organisations work better than free generation, which tends toward foreign entities. Check span boundaries by hand.
- **Question answering and instruction data.** Self-instruct works, but ground it in real, locally relevant source text so the model does not invent facts.

## Scenario-based generation

Build data for the specific situations a model must handle, not for whatever is easiest to generate. List the target scenarios first, such as rare events, edge cases, particular dialects, code-switching patterns or domains the real corpus lacks. Then generate by template, LLM or simulation to fill exactly those gaps. This covers the long tail and stress-tests a system, and it pairs well with class balancing. Have native speakers confirm that each scenario is realistic and not a stereotype.

:::note[Generation or annotation?]

Creating the scenarios is generation, and it belongs on this page. If an LLM then chooses an option for each scenario, such as a policy, an answer or a label, that choice is annotation. It must pass the check in [LLM-assisted annotation](./llm-assisted-annotation.md#check-the-model-before-you-pre-label). Keep the two steps and their provenance records separate.

:::

**Ranking and preference data** is a related case. You show two or more candidate responses and record which is better. The candidates can be generated, but the ranking is an annotation task. Using an LLM as the judge brings the same cautions as any LLM-assisted annotation: it can be unreliable in poorly covered languages and must be compared with human rankings first. For subjective or culturally grounded preferences, use human rankers.

:::note[Text only]

This chapter covers text. Synthetic speech, image and speech-text data use different techniques and quality measures. See [Automatic Speech Recognition](../asr/index.md) and [Image Data](../image-data/index.md).

:::

## Guard against synthetic monoculture

:::danger[One model, one voice]

Generating everything from a single LLM bakes that model's biases, register and dialect defaults into the dataset and flattens the variety that African NLP needs. Symptoms are repeated sentence frames, a narrow vocabulary, one standard dialect crowding out the others, and the same few names and places.

:::

Measure diversity against a human reference. Distinct-n, the share of n-grams that are unique, is a simple measure ([Li et al., 2016](../references.md#li-2016-distinct)). Compare the generated set with a human-written set of similar size:

```python title="distinct_n.py"
def distinct_n(texts, n=2):
    """Share of word n-grams that are unique. Low values mean repetitive text."""
    grams = []
    for t in texts:
        words = t.split()
        grams += [tuple(words[i:i + n]) for i in range(len(words) - n + 1)]
    return len(set(grams)) / max(len(grams), 1)

if __name__ == "__main__":
    generated = ["the food was good", "the food was good", "the food was great"]
    human = ["we ate late", "the soup was cold", "good food and kind staff"]
    print("generated distinct-2:", round(distinct_n(generated), 2))
    print("human distinct-2:    ", round(distinct_n(human), 2))
```

To counter monoculture, vary the prompts, examples, regions and registers on purpose, remove duplicates (see [Data Quality](../4_data-quality/index.md)), and add authentic human data back at every round of bootstrapping.

## Stop before model collapse

When a dataset is grown, or a generator is trained, again and again on its own output, quality falls with each generation. The rare parts of the distribution vanish first, then variety shrinks and errors build up. This is model collapse ([Shumailov et al., 2024](../references.md#shumailov-2024)). For African languages the rare parts are the minority dialects, code-switching and uncommon names that you are trying to keep, so they are the first loss.

Rules for any bootstrapping loop:

- **Never train generation N only on the output of generation N-1.** Pure recursion with no real data collapses fastest.
- **Add real human data every round.** A larger share of real data delays collapse.
- **Keep the loop shallow.** Set a cap on the number of rounds before you start, and treat each extra round as needing a reason.
- **Stop when you see warning signs.** These are falling diversity, rising near-duplicates, rare classes or dialects disappearing, or a human-only test set that stops improving. Re-validate after every round, not just at the end.

The function below turns the diversity warning sign into a stop rule. Set both limits before you start and record them:

```python title="stop_rule.py"
def keep_going(diversity_per_round, max_rounds, max_drop):
    """Return True if another round is allowed.
    diversity_per_round: a diversity score after each round, such as distinct-n.
    max_rounds: the cap you set before starting.
    max_drop: the largest fall in diversity between rounds that you will accept,
              as a fraction, for example 0.05 means 5 percent."""
    if len(diversity_per_round) >= max_rounds:
        return False
    if len(diversity_per_round) >= 2:
        previous, latest = diversity_per_round[-2], diversity_per_round[-1]
        if latest < previous * (1 - max_drop):
            return False
    return True

if __name__ == "__main__":
    history = [0.82, 0.80, 0.71]   # your own measurements
    print("run another round?", keep_going(history, max_rounds=3, max_drop=0.05))
```

## Validate, or do not ship

Synthetic data is only safe if you check it against reality:

- **Compare with real data.** Check generated data against the distribution of real data in vocabulary, length and label balance.
- **Have native speakers read it.** They should evaluate a sample for fluency and correctness before any of it trains a model.

The full protocol, with four levels of checks and the task-based test, is in [Quality assurance and validation](./quality-assurance-and-validation.md).

Watch in particular for the contamination that synthetic data spreads. An audit of web-crawled multilingual corpora found many low-resource subsets dominated by wrong-language and non-linguistic text ([Kreutzer et al., 2022](../references.md#kreutzer-2022)), and model-generated text that slips into a corpus is just as hard to spot afterwards. Training models indiscriminately on generated data makes them progressively lose the tails of the real distribution, a degradation known as model collapse ([Shumailov et al., 2024](../references.md#shumailov-2024)). For a language with little real text, those tails are often the dialects, registers and rare words you most needed.

A quick distributional check catches the most common drift before a native-speaker review confirms the rest:

```python title="distribution_check.py"
from collections import Counter
import statistics

def length_stats(texts):
    lengths = [len(t.split()) for t in texts]
    return statistics.mean(lengths), statistics.pstdev(lengths)

def vocab_overlap(real, synth):
    """Share of synthetic vocabulary that also appears in real data.
    A low value means the generator is using words real speakers do not."""
    real_vocab = {w for t in real for w in t.lower().split()}
    synth_vocab = {w for t in synth for w in t.lower().split()}
    return len(real_vocab & synth_vocab) / len(synth_vocab) if synth_vocab else 0.0

def report(real_texts, synth_texts, synth_labels):
    print("real length (mean, sd): ", length_stats(real_texts))
    print("synth length (mean, sd):", length_stats(synth_texts))
    print("vocab overlap:          ", round(vocab_overlap(real_texts, synth_texts), 3))
    print("synth label balance:    ", Counter(synth_labels))

if __name__ == "__main__":
    # Replace these with your own lists. They only show the expected shape.
    real_texts = ["the soup was cold", "we ate late tonight"]
    synth_texts = ["the soup was hot", "we ate early today", "the soup was good"]
    synth_labels = ["negative", "positive", "positive"]
    report(real_texts, synth_texts, synth_labels)
```

Synthetic text that is far shorter or longer than real text, or that shares little vocabulary with it, is a sign the generator has wandered off the language, and a skewed label balance means it is over-producing the easy classes. These checks are necessary but not sufficient: passing them only earns the data a native-speaker read, not a place in the training set. Treat synthetic data as a supplement to real, human-made data for African languages, never as a replacement for it.

## Label and document what is synthetic

Once synthetic items pass review, keep them distinguishable from real ones for the life of the dataset:

- **Mark every record.** Add a field that says whether it is human-written, augmented (and from which real item), or fully generated. Record the model, prompt and date that produced it. This lets you, and anyone reusing the data, train with or without the synthetic portion, report results separately, and remove it later if a problem surfaces.
- **Keep evaluation and test splits entirely human-made.** A test set that contains generated text measures how well a model imitates the generator, not how well it handles the language.
- **Document and check terms.** State the share and origin of synthetic data in the dataset's documentation, and check the generating model's terms of use before release (see [Documentation](../6_documentation/documentation.md) and [Data Governance](../data-governance/index.md)).
