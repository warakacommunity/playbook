---
ready: true
title: Bias, representation and privacy
sidebar_label: Bias and privacy
last_update:
  date: 2026-12-15
  author: Kedir Yassin Hussen
---

# Bias, representation and privacy

An LLM brings two risks into a data project. It carries one model's view of the world into every item it writes or labels, and it moves text between your data and a provider's servers. This page covers what is specific to LLMs. For the general rules, see [Inclusive and bias-aware annotation](../3_annotation-design/inclusive-bias-aware.md), the [bias and harm guidance](../data-governance/index.md#bias-representation-and-harm) in Data Governance, and the sections on [personal data](../data-governance/index.md#personally-identifiable-information) and [consent](../legal-consent/index.md#consent).

:::tip[Key points]

- Synthetic data can amplify and flatten bias, because every item passes through one model's view.
- Audit generated data with native speakers, and do not rely on metrics alone.
- Remove personal data before text leaves your control, and scan generated text for copied content.
- Set the privacy policy before the first generation run, not after a leak.

:::

## Bias and cultural representation

Watch for four problems, especially in African languages:

- **Bias amplification.** Generating more of a class can harden whatever stereotype the model links to it, for example which groups it ties to which sentiments.
- **Cultural misrepresentation.** Foreign names, foods, places, holidays and social settings appear where local ones belong. Generated "African" text is often a stereotype of African text.
- **Dialect and register flattening.** Models pull varied speech into one standard form. Examples are regional varieties of Pidgin, urban and rural registers, and code-switched speech such as Sheng. This erases the variety that motivates the project.
- **Tone and orthography errors** that fall harder on some languages than on others.

Models are known to be weaker in many African languages ([Ojo et al., 2025](../references.md#afrobench)), so these problems are likelier here, not rarer. Mitigations:

- **Use local lists.** Build lists of names, places, foods and topics with community members, and put them into prompts and templates.
- **Audit with native speakers.** Ask them to read for skew and stereotype. A metric cannot see either.
- **Keep varieties apart on purpose.** Generate each variety separately, label it, and ask a speaker of that variety to validate it.
- **Filter harmful content with people.** Automated filters miss culturally specific slurs and flag reclaimed terms by mistake. See [Hate speech analysis](../11_text-classification/hate-speech-analysis.md).
- **Write the known biases into the dataset's documentation.** See [Documentation, disclosure and risk](./documentation-and-risk.md).

A simple count can support the audit. It measures how much of a text set uses your local lists. Compare a generated set with a human-written set of the same kind:

```python title="local_share.py"
def local_share(texts, local_terms):
    """Share of texts that mention at least one term from a local list."""
    terms = {t.lower() for t in local_terms}
    hits = sum(1 for text in texts if terms & set(text.lower().split()))
    return hits / max(len(texts), 1)

if __name__ == "__main__":
    # Replace with your own lists. They only show the expected shape.
    local_names = ["Amina", "Kofi", "Wanjiru"]
    generated = ["John went to the market", "Amina went to the market"]
    human = ["Kofi went to the market", "Wanjiru sold maize today"]
    print("generated:", local_share(generated, local_names))
    print("human:    ", local_share(human, local_names))
```

A much lower share in the generated set suggests the model is defaulting to foreign names. It does not show that the local text is good. Native speakers still have to read it.

## Privacy

### What you send to the model

Real text may hold names, phone numbers or private details. Sending it to a hosted model can break the consent that people gave, so check the consent terms and the [purpose limits](../legal-consent/index.md#purpose-limitation-and-downstream-use) before any call. Then:

- Remove or replace personal data before the text leaves your control.
- Prefer a model that runs on your own machine for sensitive material.
- Read the provider's data-retention terms, including whether your inputs can be used to train its models.

The function below hides simple patterns only. Phone number formats vary by country, and names and addresses are not caught at all, so treat it as a first pass and have a person check a sample:

```python title="redact.py"
import re

PII = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+|\+?\d[\d\s-]{7,}\d")

def redact(text):
    return PII.sub("[REDACTED]", text)

if __name__ == "__main__":
    print(redact("Call me on +234 803 555 1234 or write to a@b.com"))
```

### What comes back from the model

Language models can repeat text they were trained on. Researchers extracted verbatim training sequences from a large model, including names, phone numbers and email addresses, by querying it ([Carlini et al., 2021](../references.md#carlini-2021)). So generated text can carry personal or copyrighted content into your "synthetic" set. Scan it against known sources before release:

```python title="leak_scan.py"
def leaks(text, sources, n):
    """True if any run of n consecutive words in text also appears in a source."""
    words = text.split()
    runs = {" ".join(words[i:i + n]) for i in range(len(words) - n + 1)}
    return any(run in source for source in sources for run in runs)

if __name__ == "__main__":
    source_corpus = ["the committee met on tuesday to approve the annual budget"]
    synth_item = "officials said the committee met on tuesday to approve it"
    n = 5   # run length to flag, tune on a sample you have checked by hand
    print("verbatim leak:", leaks(synth_item, source_corpus, n))
```

### What the released data can reveal

Synthetic data is not anonymous by default. A model trained on private records can leak whether a given record was in its training data, and attacks that test this are well studied ([Shokri et al., 2017](../references.md#shokri-2017)). If the data comes from sensitive records, treat the synthetic version with the same care as the source. Differential privacy is a training method that limits what a model can reveal about any one record ([Abadi et al., 2016](../references.md#abadi-2016)). It adds cost and can lower quality, so consider it for high-risk data and ask for expert help.

Write a sensitive-data policy before the first generation run. It should say what may be sent to a model, who may see the outputs, and how long they are kept. For storage and access rules, use [Data Governance](../data-governance/index.md#securing-data-during-annotation).
