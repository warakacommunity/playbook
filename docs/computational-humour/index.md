---
title: Computational Humour
ready: true
last_update:
  date: 2026-12-10
  author: Sukairaj Hafiz Imam
---

# Computational Humour

Computational humour covers four tasks: detecting humour, explaining why something is funny, generating humour, and evaluating it. All four need data that records not only whether an item is funny, but also for whom, why, and whether it is acceptable. This page shows how to collect and annotate such data for African languages.

A survey of 74 humour-generation studies published between 2020 and 2026 found that resources were publicly available in only 28.4% of them, and none of the 19 released resources had a persistent identifier. Only 10 studies reported annotation guidelines, and only 4 evaluated cultural appropriateness directly ([Imam et al., 2026](../references.md#imam-2026)). The gap is therefore not only missing data, but data that cannot be found, reused or checked.

:::tip[Key points]

- Separate facts from opinions. Resolve disagreement on facts, such as the transcript or which proverb appears. Keep every annotator's answer on opinions, such as how funny an item is.
- Record who is speaking to whom. The same line can be friendly teasing between peers and an insult towards an elder.
- Rate offensiveness separately from funniness. A line can be both.
- Label a proverb's role. A proverb is not a joke by default.
- Have native speakers from the intended audience annotate and evaluate the data, and describe them in the dataset card.

:::

![Map of this page. Band 1 explains the problem and the four tasks, band 2 designs the labels, band 3 builds, checks and releases the data. Ethics applies to every section.](images/humour-section-map.svg)

*Figure 1. Map of this page. Section numbers in the figure match the numbered headings below.*

## 1. Why humour data is hard to build {#why-hard}

- **People disagree on what is funny.** The perception of humour varies with age, gender and background. In one shared task, each text was rated for humour and offence by 20 annotators aged 18 to 70 ([Meaney et al., 2021](../references.md#meaney-2021)). For spontaneous humour in German press conferences, annotator agreement on whether humour was present was only α = 0.19 ([Christ et al., 2025](../references.md#christ-2025)). Low agreement is expected, not a sign of failure.
- **Humour depends on shared knowledge.** A joke works only if the listener knows the reference, the proverb or the social norm behind it.
- **Context and relationship decide meaning.** Who says it, to whom, and where can turn the same words into a joke or an insult.
- **Wordplay does not survive translation.** Translating English jokes into an African language rarely gives native humour. Collect humour in the language.
- **The line between funny and hurtful moves.** It depends on the audience, so safety must be judged by that audience.

## 2. Four tasks, four kinds of data {#four-tasks}

Decide which tasks the dataset will support before collecting anything, because each task needs different labels.

| Task | Data unit | Labels needed | Example resource |
|---|---|---|---|
| Detection and recognition | A text, image or clip | Humorous or not, funniness rating, offensiveness rating | HaHackathon, humour and offence ratings ([Meaney et al., 2021](../references.md#meaney-2021)) |
| Understanding and explanation | An item with its context | Mechanism, target, a short explanation of why it is funny | New Yorker cartoon caption benchmark ([Hessel et al., 2023](../references.md#hessel-2023)) |
| Generation | An input context or constraint | Human-written humorous responses, preference pairs | MWAHAHA, constrained joke generation in three languages ([Castro et al., 2026](../references.md#castro-2026)) |
| Evaluation | System outputs | Human ratings or pairwise preferences on several criteria | Graded funniness of edited headlines ([Hossain et al., 2020](../references.md#hossain-2020)) |

One collection can serve several tasks. A clip with funniness ratings, a mechanism label and an explanation supports detection, understanding and evaluation at once.

## 3. Theories that shape the labels {#theories}

Use theory only where it decides a label.

**Incongruity-resolution and SSTH.** A joke sets up an expectation, breaks it, and lets the listener find a second meaning that makes sense of the break ([Suls, 1972](../references.md#suls-1972)). The Script-based Semantic Theory of Humour describes this as a text compatible with two opposed scripts ([Raskin, 1984](../references.md#raskin-1984)). This gives the "script opposition" label below.

### 3.1 GTVH: six knowledge resources {#gtvh}

The General Theory of Verbal Humour describes any joke with six knowledge resources ([Attardo & Raskin, 1991](../references.md#attardo-raskin-1991)). They are parameters for describing a joke, which makes them usable both as annotation fields and as controls for generation. The table analyses one English joke.

> *My son is very patient. It took him fifteen years to learn to tie his shoelaces.*

| Knowledge resource | Question it answers | In the example |
|---|---|---|
| Script opposition | Which two opposed readings does the text allow? | Patience as a virtue against slowness as a failing |
| Logical mechanism | How is the clash resolved? | False praise: a fault is presented as a virtue |
| Situation | Who and what is involved? | A parent describing a child, shoelaces |
| Target | Who is laughed at? | The son |
| Narrative strategy | What form does the joke take? | Claim, then evidence that undercuts it |
| Language | Which wording delivers it? | The punchline "fifteen years" comes last |

Full GTVH annotation is slow and script opposition is hard to agree on. Annotate it in two tiers (Section 6).

### 3.2 Benign Violation Theory {#bvt}

Benign Violation Theory holds that humour arises when something is a violation, the violation is benign, and both are perceived at the same time ([McGraw & Warren, 2010](../references.md#mcgraw-warren-2010)). For annotation, the key question is "benign for whom?"

Hausa joking relationships (*wasan barkwanci*) show why. Certain kin, such as grandparents and grandchildren, and certain ethnic groups may tease one another freely, while in-laws must be respected rather than teased ([Gummi & Bello, 2023](../references.md#gummi-bello-2023)). A label that says only "benign" or "offensive" loses this. Record the relationship and ask annotators for whom the item would be acceptable.

## 4. Proverbs and figurative language {#proverbs}

A proverb is not a joke by default. Most proverbs are used seriously to advise, warn or criticise. Hausa humour uses proverbs in four ways:

| Use | Hausa example | Why it can be funny |
|---|---|---|
| Applied to an unexpected situation | Any proverb used about a trivial matter | The mismatch with its usual situation surprises the listener |
| Wording or ending changed | *Komai nisan dare, akwai wani online* ("However long the night, someone is online"), from *Komai nisan dare, gari zai waye* ("However long the night, dawn will come") ([Adamu, 2023](../references.md#adamu-2023)) | Listeners who know the original hear the twist |
| New saying in proverb form | *An yi sak an ga cak* ("We voted one party top to bottom, and now we are stuck"), a political postproverbial ([Sani, 2024](../references.md#sani-2024)) | It mocks a public situation in a familiar form |
| Indirect criticism | A proverb aimed at someone present without naming them | Indirectness keeps the violation benign |

By contrast, *Idan tururuwa ta so lalacewa, sai ta fara gashi* ("When an ant is about to perish, it grows wings") is normally a serious warning that sudden pride signals a fall ([Imam, 1940](../references.md#imam-1940)). Annotate the proverb's role, not just its presence (layer E in Section 6).

Build a proverb list before annotation: each proverb with an ID, its canonical form, a literal gloss, its intended meaning and a source. Annotators then link items to the list instead of retyping proverbs, which keeps spelling and diacritics consistent.

## 5. Collection pipeline {#pipeline}

![Eight-stage pipeline in two rows. Prepare the material: scope and ethics plan, sources and rights, segment and transcribe, proverb linking. Label, check and release: annotation, agreement and quality, safety review, documentation and release. Dashed loops return from agreement to annotation and from safety review to sources. A community review band runs under every stage.](images/humour-collection-pipeline.svg)

*Figure 2. Humour data collection pipeline.*

1. **Scope and ethics plan.** Choose the tasks from Section 2. Agree with community partners which topics are out of scope, such as jokes about religion or ethnic groups.
2. **Sources and rights.** Humour can be *elicited* (people write or tell jokes for the project) or *found* (comedy shows, cartoons, books, social media posts). Found material belongs to its creators. Record the licence or permission for each source, and remove personal information from social media posts. See [Licence selection](../legal-consent/index.md#licence-selection).
3. **Segment and transcribe.** Cut long recordings into items and keep the source and timestamps with each one. Transcribe verbatim in the standard script, keeping diacritics and special letters such as Hausa ɓ, ɗ and ƙ. See [Segmenting long recordings](../asr/index.md#segmenting-long-recordings).
4. **Proverb linking.** Link every proverb or figurative expression to the proverb list (Section 4).
5. **Annotation.** Apply the scheme in Section 6.
6. **Agreement and quality.** Check agreement per field (Section 7). If agreement on a factual field is low, revise the guidelines and recalibrate annotators.
7. **Safety review.** A separate group of native-speaker reviewers checks items marked as offensive or as targeting a sensitive group. They decide whether to keep, restrict or drop each item.
8. **Documentation and release.** Publish a dataset card, a persistent identifier and a licence (Section 10).

## 6. Annotation scheme {#annotation}

The scheme has six layers. Layers A and E are mostly facts, so disagreements are resolved to one value. Layers B and D are opinions, so every annotator's answer is kept and released.

**Task specification: humour annotation**

| Layer | Fields | Type | Who |
|---|---|---|---|
| A. Item and context | Source, modality, language variety, script, setting, relationship between speaker and listener (peers, elder and younger, in-laws, joking partners, public), intended audience | Fact | One annotator, checked by a second |
| B. Humour judgement | Intended to be funny (yes, no, unsure), funny to the annotator (yes, no), funniness (1 to 5, only if funny), confidence (low, medium, high) | Opinion | At least three annotators, every label kept |
| C. Mechanism (GTVH) | *Light, all items:* target, logical mechanism, narrative strategy. *Full, a sample:* adds script opposition, situation and language | Expert judgement | Trained annotators, agreement reported |
| D. Benign violation and safety | Norm broken (social, moral, religious, linguistic, logical, none), acceptable for whom (peers, elders, general public, nobody), offensiveness (0 to 3), sensitive target (religion, ethnicity, gender, disability, age, none) | Opinion | At least three annotators, every label kept |
| E. Proverb and figurative use | Proverb ID from the list, role (source of the humour, supporting, incidental), use (unexpected situation, altered wording, new coinage, indirect criticism) | Fact for the ID, expert judgement for role and use | Trained annotators, agreement reported |
| F. Explanation | One or two sentences on why the item is or is not funny | Free text | One or two annotators, optional |

Start with short controlled lists and extend them from the pilot. Useful starting lists are:

- **Logical mechanism:** exaggeration, reversal, false praise, faulty reasoning, wordplay, literal reading, unexpected ending.
- **Narrative strategy:** one-liner, question and answer, dialogue, story, caption, performance.
- **Target:** none, self, individual, group (name it), institution or public figure.

**Annotator profile.** With consent, record each annotator's age band, region, gender (optional) and familiarity with proverbs once, and link it to their labels by an anonymous ID. Humour ratings differ by these factors, so users need them to interpret the labels.

One released record, with per-annotator labels kept:

```json
{
  "item_id": "hau_0412",
  "text": "Komai nisan dare, akwai wani online.",
  "language": "hau",
  "source": "social_media",
  "relationship": "public",
  "proverb_id": "prv_0087",
  "proverb_role": "source_of_humour",
  "proverb_use": "altered_wording",
  "mechanism_light": {"target": "none", "logical_mechanism": "unexpected_ending", "narrative_strategy": "one_liner"},
  "judgements": [
    {"annotator": "ann_03", "intended_funny": "yes", "funny": "yes", "funniness": 4, "offensiveness": 0, "acceptable_for": "general_public"},
    {"annotator": "ann_07", "intended_funny": "yes", "funny": "yes", "funniness": 3, "offensiveness": 0, "acceptable_for": "general_public"},
    {"annotator": "ann_11", "intended_funny": "yes", "funny": "no", "funniness": null, "offensiveness": 0, "acceptable_for": "general_public"}
  ]
}
```

## 7. Quality and agreement {#quality}

- **Pilot first.** Annotate 50 to 100 items, compare answers, and revise the guidelines and controlled lists before full annotation.
- **Measure agreement per field.** Report Krippendorff's α for each field, not one overall number. It handles missing labels and ordinal scales such as funniness and offensiveness.
- **Resolve facts, keep opinions.** Adjudicate layers A and E and the proverb ID. Do not adjudicate layers B and D. Human label variation often carries real information ([Plank, 2022](../references.md#plank-2022)). Release the full set of ratings and, if needed, a mean or majority label beside it.
- **Flag controversial items.** Items whose funniness or offensiveness ratings vary widely are useful. HaHackathon released a label for humour ratings that were controversial among annotators ([Meaney et al., 2021](../references.md#meaney-2021)).
- **Protect annotators.** Offensive content is tiring to read. Let annotators skip items, limit session length, and rotate safety-review duties.

## 8. Ethics and cultural respect {#ethics}

- **Agree on topics that are out of scope** with community partners before collection, and record them in the dataset card.
- **Get consent** from people who tell or record humour for the project. For found material, record permission or licence per source. See [Legal and consent](../legal-consent/index.md).
- **Do not collect humour that targets real private individuals,** and remove names and identifying details.
- **Use native speakers from the intended community** for annotation, safety review and evaluation.
- **State who the annotators are.** A dataset rated only by young urban speakers is not a dataset of what "Hausa speakers" find funny.

## 9. Evaluation {#evaluation}

Human judgement is the main evidence for humour. In the survey, 62 of 74 studies used human evaluation, but only 29 reported statistical testing ([Imam et al., 2026](../references.md#imam-2026)).

- **Rate criteria separately:** funniness, relevance to the context, cultural appropriateness and offensiveness. A fluent output can be unfunny, and a funny output can be offensive.
- **Use raters from the intended audience** who did not annotate the training data, and describe them.
- **Use LLM judges only as a screening aid.** Where LLM judges were compared with human raters, they diverged. Japanese raters valued empathy while LLM judges valued novelty ([Sakabe et al., 2026](../references.md#sakabe-2026)). Optimising for engagement can also reward stereotypes and toxicity ([Dogra et al., 2026](../references.md#dogra-2026)). Measure an LLM judge's agreement with native raters before relying on it.
- **Report uncertainty:** the number of raters, agreement and confidence intervals or significance tests.

## 10. Documentation and release {#release}

- **Dataset card.** Use the [dataset card template](../templates/dataset-card.md) and add the annotator profile summary, the controlled lists, agreement per field and the share of items flagged in the safety review.
- **Release every rating,** not only the averaged labels, with anonymous annotator IDs.
- **Persistent identifier and licence.** Deposit the data with a DOI and a named data licence. State the terms inherited from each source.
- **Separate human-written and model-generated items** and mark which is which.

## 11. What breaks {#what-breaks}

- **One "gold" funniness label.** Averaging hides real disagreement. Fix: release every rating and flag controversial items.
- **Funny treated as safe.** Offensive items rated as funny end up as positive training examples. Fix: rate offensiveness separately and run a safety review.
- **Every proverb labelled as a joke.** The model learns that proverbs are punchlines. Fix: label the proverb's role.
- **Translated jokes presented as native humour.** English wordplay does not carry over. Fix: collect humour in the language and mark any translated items.
- **The model judges itself.** The same model generates and scores the outputs. Fix: evaluate with native raters who are independent of the training data.
- **Annotators not described.** Ratings cannot be interpreted. Fix: publish the annotator profile summary.
