---
title: Building Image-Text Data
sidebar_label: "Building Image-Text Data"
ready: true
sidebar_position: 4
last_update:
  date: 2026-12-13
  author: Melat Desta Ilmeya
---

# Building Image-Text Data

Both image-text tasks in this chapter rest on the same groundwork: images, African-language text, and a reliable record of how well the two match. This page covers what VQA and captioning have in common. It explains where pairs come from, how to find images that fit the text, how to score and keep noisy pairs, and how to split and check the data before training. Task-specific guidance stays on the [VQA](./vqa.md) and [captioning](./captioning.md) pages. The image side (capture, selection, annotation tools, privacy) is covered in the [Image Data chapter](../image-data/index.md).

:::tip[Key points]

- Record where every text came from: written natively, translated, or drafted by a model and post-edited.
- Score how well each image and text match, and check that the scorer works in your language before trusting it.
- Keep low-scoring pairs with their score instead of deleting them; decide how to use them later.
- Split by image and by near-duplicate group, never by pair.
- Build the test set from new local photos with natively written text, and audit it by hand.
- For spoken pairs and for memes, keep the same record and add the fields described below.

:::

## Where image-text pairs come from

| Source | What you get | Watch out for |
|---|---|---|
| **Existing African-language sets** | HaVQA ([HaVQA, 2023](../references.md#havqa-2023)), AfriCaption ([AfriCaption, 2025](../references.md#africaption-2025)), CVQA ([Romero et al., 2024](../references.md#romero-2024-cvqa)), Afri-MCQA ([Tonja et al., 2026](../references.md#tonja-2026-afrimcqa)) | Check each licence. HaVQA and AfriCaption are translations of English datasets over Western images. |
| **Multilingual evaluation sets** | Crossmodal-3600 has natively written captions in 36 languages, including Swahili, for geographically diverse images ([Thapliyal et al., 2022](../references.md#thapliyal-2022)) | Evaluation only, and few images per language. |
| **Web pairs** | Image alt text, news photo captions, social media posts | Mostly weak or noisy matches; copyright and consent are often unclear. |
| **Community collection** | Local photos, with questions or captions written by native speakers | The highest quality, and the slowest and most expensive route. |
| **Model drafts** | Captions or questions drafted by a multimodal model, then corrected by native speakers | Drafts can name things that are not in the image, and editors tend to keep a draft's framing. |

Large web corpora are built by matching images to text at scale. DataComp, for example, starts from a pool of 12.8 billion Common Crawl pairs and studies how filtering changes the resulting model ([Gadre et al., 2023](../references.md#gadre-2023)). African-language pairs are a small share of such pools, so web pairs are best treated as cheap, noisy training data, never as evaluation data.

## Choose how the text is written

The VQA and captioning pages explain why natively written text is better than translated text. Most projects still mix origins, so decide the mix in advance and record it for every pair:

| Origin | Use it for | Rule |
|---|---|---|
| `native` | Test sets and high-value training data | The writer sees only the image, never an English version. |
| `human-translation` | Extending an existing English set | The translator checks every result against the image. |
| `mt-post-edited` | Scaling up training data | Native speakers correct the machine translation while looking at the image. |
| `model-draft-post-edited` | Scaling up captions | Editors delete anything not visible in the image; spot-check a sample against fully native captions. |

Keep test sets `native` only. A model that learned from translated text can score well on translated test data without handling the language as speakers write it ([VQA limitations](./vqa.md#known-limitations-to-watch-for)).

## Find images that fit the text you need

Sometimes the questions or concepts come first (crops, markets, local dishes, traditional dress) and you need images that show them. Text-to-image search narrows a large photo collection to candidates:

1. Embed every image once with a vision-language encoder.
2. Search with a short description of the concept, in English or another language the encoder handles well.
3. Re-rank the top results with a stronger multimodal model.
4. Have a native speaker confirm each image before anyone writes text for it.

Do not skip step 4. On INQUIRE, a benchmark of expert natural-world queries over five million images, the best models stayed below 50% mAP@50, although re-ranking helped ([Vendrow et al., 2024](../references.md#vendrow-2024)). Culturally specific concepts in African settings are likely to be harder still. For selecting images by other criteria, see [Collecting & Preparing Image Data](../image-data/collecting-preparing-image-data.md).

## Score how well image and text match

A match score tells you which pairs are probably wrong. The usual method is CLIP filtering: embed the image and the text, and compute their cosine similarity. LAION and DataComp both rely on scores of this kind ([Gadre et al., 2023](../references.md#gadre-2023)). Three problems matter for African languages:

- **English bias.** CLIP-style scorers are trained mostly on English, so they give lower scores to good pairs in other languages and filter them out. Nguyen et al. translated all pairs to English before scoring, which kept far more non-English data and improved the resulting model; on the geographically diverse GeoDE benchmark, the largest gain was for Africa ([Nguyen et al., 2024](../references.md#nguyen-2024)). A multilingual encoder such as SigLIP 2 ([Tschannen et al., 2025](../references.md#tschannen-2025)) is another option, but check its coverage of your language.
- **Text in the image.** When a caption repeats words that appear in the image (signs, packaging, posters), the score can be high even if the caption says nothing about the scene. One fix is to also score the horizontally flipped image, which makes the written text unreadable to the scorer ([Yu et al., 2023](../references.md#yu-2023-filtering)).
- **No ground truth.** A score is only useful if it separates good pairs from bad ones in your data. Before using it, have native speakers label 100 to 200 pairs as matching or not, and check that the score ranks them correctly.

### Keep the score, not just the survivors

The common practice is to drop every pair below a threshold. For scarce languages, that throws away data you cannot replace. Dufour et al. kept all pairs and gave the model each pair's coherence score as an extra input. Their image generation models then followed prompts better than models trained only on the filtered subset ([Dufour et al., 2024](../references.md#dufour-2024)). That result is for image generation, but the data lesson carries over: store the score with every pair, and decide later whether to filter, down-weight or condition on it.

## Record each pair

Store one record per image-text pair, with its origin and score:

```json
{
  "pair_id": "amh-cap-000412",
  "task": "caption",
  "image_file": "images/market-0412.jpg",
  "image_group": "g-0193",
  "image_source": "community_photo",
  "licence": "CC-BY-4.0",
  "contributors": [["ann-07", "consent-v2"], ["ph-031", "photo-consent-v1"]],
  "language": "amh",
  "script": "Ethi",
  "text": "በገበያው ውስጥ ሴቶች ቲማቲም እና ሽንኩርት ይሸጣሉ።",
  "text_origin": "native",
  "source_text": null,
  "annotator_id": "ann-07",
  "reviewed_by": "rev-02",
  "match_score": 0.31,
  "scorer": "name and version of the scoring model"
}
```

| Field | Why it matters |
|---|---|
| `image_group` | The near-duplicate group of the image, used for splitting (see [Splits and near-duplicates](../image-data/splits-and-duplicates.md)). |
| `text_origin`, `source_text` | Separates native text from translated or post-edited text. `source_text` keeps the original text when there is one. |
| `licence`, `contributors` | Say what can be released, and under what terms. `contributors` lists each person behind the pair (writer, photographer, speaker) with the consent text version they accepted. It is the same field the speech chapters use, and the one the [consent filter](../legal-consent/index.md#from-consent-record-to-release-metadata) reads. |
| `match_score`, `scorer` | Makes filtering decisions repeatable and reversible; `scorer` names the model that produced it. |

VQA records add `question`, `answers` and `answer_type`, as shown on the [VQA page](./vqa.md#what-the-data-looks-like).

## When the text is spoken

Some image-text data is recorded rather than written. This suits languages that are spoken more than written, and contributors who do not read or write. African examples:

- **YFACC** has spoken Yorùbá captions for 6,000 Flickr images, recorded by a single speaker ([Olaleye et al., 2022](../references.md#yfacc-2022)).
- **BIG-C** has over 180 hours of Bemba conversations about images ([Sikasote et al., 2023](../references.md#bigc-2023)).
- **WAXAL** collected its ASR data by asking people to describe images ([Diack et al., 2026](../references.md#waxal-diack-2026)).

Choose the setup before recording, because each gives different data:

| Setup | `speech_type` | What you get |
|---|---|---|
| A speaker reads a written caption aloud | `read` | Audio for an existing caption set. Audio and text match word for word. |
| A speaker describes the image in their own words | `prompted` | Natural descriptions. A transcript has to be made afterwards. |
| Two speakers talk about the image | `conversation` | Dialogue about the image, as in BIG-C. |

Keep the pair record and add the audio fields:

```json
{
  "pair_id": "yor-spk-000215",
  "task": "spoken_caption",
  "image_file": "images/market-0215.jpg",
  "image_group": "g-0088",
  "audio_file": "audio/yor-spk-000215.wav",
  "speech_type": "prompted",
  "elicitation_style": "image_description",
  "transcript": "Àwọn obìnrin ń ta ẹ̀fọ́ ní ọjà.",
  "language": "yor",
  "script": "Latn",
  "text_origin": "native",
  "contributors": [["spk_012", "consent-v2"], ["ph-031", "photo-consent-v1"]]
}
```

`speech_type` and `elicitation_style` take the values defined in the [ASR chapter](../asr/index.md#tag-every-clip-with-its-speech-type). Recording, transcription and per-type evaluation follow that chapter too. Split by `image_group` as below, and also keep each speaker in one split, so that a test score is not inflated by a known image or a known voice. The [Speech layer](../agri-advisory/speech-layer.md) page shows the same pattern for agricultural photos.

## When the meaning needs both image and text

Memes, cartoons and posts with text on an image often mean something that neither part says alone. A plain photo and a plain caption can together make an insult or a joke. On 2,000 Amharic memes, a hate speech model reached 75% accuracy with text and image together, against 63% with text alone and 69% with the image alone ([Jigar et al., 2024](../references.md#jigar-2024)). Amh3MD labels 8,053 Amharic text-image posts as misinformation, disinformation, mal-information or normal ([Woldegiorgis et al., 2026](../references.md#amh3md-2026)).

Label each part on its own, then the pair:

| Field | Annotator sees | Purpose |
|---|---|---|
| `text_label` | The text only | What the text says alone |
| `image_label` | The image only, with the text on it masked | What the picture says alone |
| `combined_label` | Both | The label the model learns |

Run the single-part passes first, or give them to other annotators, so that the combined reading does not leak into them. Pairs where both single labels are neutral and the combined label is not are the ones that need both modalities. Report how many the test set has.

- **Type out the text on the image.** Store it in `overlay_text`, written by a native speaker. OCR is unreliable on meme fonts and on many African scripts.
- **Group by template.** Many memes reuse one base image with new text. Use the base image as the `image_group`, so a template never sits in both training and test ([Find near-duplicates](../image-data/splits-and-duplicates.md#find-near-duplicates)).
- **Reuse existing label sets.** Take hate speech labels, targets and severity from [Hate Speech Analysis](../11_text-classification/hate-speech-analysis.md), and humour and irony labels from [Computational Humour](../computational-humour/index.md#annotation).
- **Protect annotators.** Hateful images can be harder to look at than text. Follow [Annotator safety & well-being](../11_text-classification/annotation.md#annotator-safety--well-being).
- **Check the rights.** Social media images rarely come with a clear licence. Decide what you may release before collecting ([Licence selection](../legal-consent/index.md#licence-selection)).

## Split by image, not by pair

One image usually has several captions or questions. If they fall into different splits, the model sees the test image during training. Split by `image_group` so that every pair from an image and its near-duplicates lands in the same split, then keep only native text in the test set:

```python title="split_pairs.py"
import pandas as pd
from sklearn.model_selection import GroupShuffleSplit

pairs = pd.read_json("pairs.jsonl", lines=True)

splitter = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
train_idx, test_idx = next(splitter.split(pairs, groups=pairs["image_group"]))
train, test = pairs.iloc[train_idx], pairs.iloc[test_idx]

test = test[test["text_origin"] == "native"]
assert set(train["image_group"]).isdisjoint(test["image_group"])

low = train[train["match_score"] < train["match_score"].quantile(0.10)]
low.sample(n=min(200, len(low)), random_state=42).to_json("review_low_match.jsonl", orient="records", lines=True, force_ascii=False)
```

The last two lines write a sample of the lowest-scoring training pairs for native speakers to review. Their judgements show whether the low scores mark real errors or just a scorer that does not know the language.

## Check before you train or report

- **Probe for invented objects.** Ask a model yes/no questions about objects that are and are not in each test image. This is the POPE method, which found severe object hallucination in large vision-language models ([Li et al., 2023](../references.md#li-2023-pope)). Use object lists from your own annotations, named in your language.
- **Run a text-only baseline.** Give the model each question without the image. If accuracy stays high, the questions can be answered from language alone and do not test vision.
- **Avoid web images in the test set.** Public web images may already be in a model's training data. Test on new photos that have not been posted online.
- **Audit the test set by hand.** Label errors in benchmarks hide real model failures ([Vendrow et al., 2025](../references.md#vendrow-2025)). Have a second native speaker check every test pair against its image, as described in [Image Annotation](../image-data/image-annotation.md#audit-the-test-set).

## Privacy in the text as well as the image

Captions and answers can identify people even when the image is blurred: a name, a village, a clinic, or a description of a person's condition. Apply the same review to the text as to the image, and remove names of private individuals unless they gave consent. For the image side, see [Visual privacy](../image-data/visual-privacy.md).

## Further reading

- DataComp ([Gadre et al., 2023](../references.md#gadre-2023)): a benchmark for building image-text training sets, and the main reference for filtering choices.
- Multilingual Diversity Improves Vision-Language Representations ([Nguyen et al., 2024](../references.md#nguyen-2024)): why English-biased filtering discards useful non-English pairs, and how translation before scoring helps.
- Coherence-Aware Diffusion ([Dufour et al., 2024](../references.md#dufour-2024)): keeping noisy pairs with a coherence score instead of dropping them.
- Crossmodal-3600 ([Thapliyal et al., 2022](../references.md#thapliyal-2022)): a protocol for natively written captions in many languages, with consistent style.
- INQUIRE ([Vendrow et al., 2024](../references.md#vendrow-2024)): text-to-image retrieval, and how hard expert queries remain.
- POPE ([Li et al., 2023](../references.md#li-2023-pope)): a simple test for object hallucination.
