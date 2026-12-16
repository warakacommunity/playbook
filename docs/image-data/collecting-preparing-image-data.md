---
sidebar_position: 13
title: Collecting & Preparing Image Data
sidebar_label: "Collecting & Preparing Image Data"
ready: false
last_update:
  date: 2026-12-09
  author: Melat Desta Ilmeya
---

# Collecting & Preparing Image Data

This page walks through the data stages of an image-annotation project end to end: choosing **where** the images come from, **how** to select and sample them, how to **clean and standardise** them before annotation, and how to keep **quality** under control throughout. It applies to all three example tasks: [classification](./classification.md), [object detection](./object-detection.md) and [segmentation](./segmentation.md).

:::tip[Key points]

- Choose sources that show the conditions the model will meet in use: the same devices, places, seasons and lighting.
- Record capture metadata (site, device, date, collector) at collection time; it cannot be recovered later and it drives sampling, splits and audits.
- Strip location and device metadata from every file at ingest, and keep the originals in restricted storage.
- Remove exact and near-duplicate images, and filter unusable ones, before annotation and before splitting.
- Combine selection methods: a random sample keeps the true distribution visible; stratified, model-assisted and active selection find the rare cases.

:::

## Data sources

The best source depends on the task, the domain and where the model will be used. A model that will run on farmers' phones should be trained on phone photos taken in fields, not on studio images. How far accuracy falls when this is ignored is shown on the [classification page](./classification.md#what-the-data-looks-like).

| Source | Best suited to | Caveat |
|---|---|---|
| Field photos on phones (farmers, health workers, enumerators) | Agriculture, health and any model that will run on phones | Varied devices, framing and lighting; needs a capture protocol and consent |
| Camera traps | Wildlife and livestock monitoring | Most frames are empty or near-identical bursts; frames from one camera are highly correlated |
| Drone, aerial and satellite imagery | Land cover, crop fields, buildings, settlements | Very large files, licence terms set by the provider; see [Large and geo-referenced imagery](./large-imagery.md) |
| Clinic, laboratory and microscope images | Medical and diagnostic tasks | Personal health data; needs ethics approval, de-identification and expert annotators |
| Archives and scanned collections | Historical photos, specimens, heritage | Rights may be unclear; scan quality varies; text-heavy pages belong in [Document AI](../ocr-document-ai/index.md) |
| Web and social media images | Broad everyday categories | Copyright and consent unclear; geographic skew; easy to collect near-duplicates |
| Existing open datasets | Comparison and pre-training | May not match your region, devices or label set; check the licence before you mix it with your own data |

Open datasets also carry a geographic skew that lowers accuracy on African images; see the [Image Data overview](./index.md) and [Representativeness audits](./representativeness.md) before using one as a benchmark.

African examples show the range. Snapshot Serengeti placed 225 camera traps across 1,125 km² of Serengeti National Park in Tanzania, and volunteers on a citizen-science website recorded the species, count, behaviour and presence of young in each image ([Swanson et al., 2015](../references.md#swanson-2015)). The Makerere AI Lab collected cassava leaf images in Ugandan fields for disease classification ([Mwebaze et al., 2019](../references.md#icassava-2019); [Tusubira et al., 2022](../references.md#makerere-cassava-2022)).

:::tip[Tip]
When choosing a source, prefer images that show the phenomenon in the conditions where the model will be used. If the model will see blurred, badly lit phone photos, the training and test sets must contain them too.
:::

## Writing a capture protocol

When you collect your own images, write a short capture protocol before the first photo is taken and train the collectors on it. The [Vision overview](../sections/vision.md) covers the field-capture mechanics shared with documents and video (one task per site, live photos versus gallery picks, format conversion, offline uploads); the protocol adds what is specific to your images. A protocol makes images comparable across collectors and sites, and it is far cheaper than discarding images later. Cover at least:

1. **Device and settings.** Which phones or cameras, the minimum resolution, the file format (keep the camera's original JPEG or RAW, do not resize on the device), and whether flash or zoom is allowed.
2. **Framing.** What must be in the picture and how close: one leaf filling most of the frame, or the whole plant; the full animal; the whole wound with a size reference such as a ruler.
3. **Conditions to cover on purpose.** Times of day, seasons, weather, backgrounds, and the device models your users actually own. Plan these as quotas, not as luck.
4. **What to record with each image.** Site or region, date, device, collector ID, and any field observation that the label depends on, such as the crop variety or the confirmed diagnosis.
5. **Consent and privacy.** Who may appear in the frame, how consent is recorded, and what to do about bystanders, faces, number plates and homes; see [Visual privacy](./visual-privacy.md#keep-it-out-at-capture).

Store the capture metadata in a table next to the images, one row per file, keyed by a stable image ID rather than by the file name the camera gave it.

## Collection & selection approaches

Collected images usually outnumber what you can afford to annotate, and they are rarely spread evenly across the conditions you care about. Select the images to annotate with one or more of the approaches below, and keep the metadata (source, site, device, time, collection method) for each.

**Random sampling.** Select images uniformly at random from the pool. This is the baseline for every project, because it is the only sample whose label distribution estimates the true one. Keep a random slice even when you use the other methods, and draw the test set from it.

**Stratified sampling.** Divide the pool into strata, such as site, region, device model, season or camera, and sample from each. This guarantees that rare conditions appear in the annotation set. Stratify on capture metadata, not on labels you do not yet have.

```python
import pandas as pd

meta = pd.read_csv("capture_metadata.csv")   # one row per image: image_id, site, device, month, ...

strat = meta.sample(frac=1, random_state=42).groupby(["site", "device"]).head(200)  # up to 200 per site x device cell
print(strat.groupby(["site", "device"]).size())
```

**Model-assisted filtering.** Use an existing model to remove images that need no human attention, or to find likely examples of a rare class. In camera-trap projects, about 70% of images are empty because of false triggers, and a general animal detector can screen them out before anyone annotates ([Beery et al., 2019](../references.md#beery-2019)). Open-vocabulary detectors find objects named in a text prompt with no task-specific training; Grounding DINO reached 52.5 AP on COCO without any COCO training data ([Liu et al., 2024](../references.md#liu-2024-groundingdino)), which makes it a practical first-pass filter for a new category. To find rare cases in a large collection, such as a specific behaviour or symptom, search it with a text query: an image–text model such as CLIP ranks the whole collection quickly, and a larger vision-language model re-ranks the top results more accurately. Expert-level queries remain hard; on the INQUIRE benchmark of 250 ecological queries over five million natural-world images, the best models stayed below 50% mAP@50, and re-ranking with stronger multimodal models improved results ([Vendrow et al., 2024](../references.md#vendrow-2024)). Treat the filter as a selection step, not as a label: record the model and threshold, and send a random sample of the images it rejected to annotators to measure what it missed.

**Active learning.** Train a model on a small seed set, then let it choose which unlabelled images to annotate next. Uncertainty sampling picks the images the model is least sure about ([Settles, 2009](../references.md#settles-2009)). For deep image models trained in batches, choosing images that cover the image embedding space (a core-set) worked better than uncertainty heuristics in image classification experiments ([Sener and Savarese, 2018](../references.md#sener-2018)). For when active learning helps and what to record about it, see [Choose what to label next: active learning](../3_annotation-design/model-assisted-annotation.md#choose-what-to-label-next-active-learning).

```python
import numpy as np

def core_set(emb_labelled, emb_pool, k):
    """Greedy k-centre selection: repeatedly pick the pool image farthest
    from everything already chosen (embeddings from any pre-trained image model)."""
    dist = np.min(np.linalg.norm(emb_pool[:, None] - emb_labelled[None], axis=2), axis=1)
    chosen = []
    for _ in range(k):
        i = int(np.argmax(dist))
        chosen.append(i)
        dist = np.minimum(dist, np.linalg.norm(emb_pool - emb_pool[i], axis=1))
    return chosen

to_label = core_set(emb_labelled, emb_pool, k=100)  # emb_*: (n_images, d) arrays; chunk distances for large pools
```

### Choosing a selection method

| Method | Use when | Cost | Bias risk |
|---|---|---|---|
| Random sampling | You want an unbiased estimate of class and condition frequencies, and a fair test set | Low | None |
| Stratified sampling | You need coverage of sites, devices, seasons or other recorded conditions | Low | Low, if strata come from metadata |
| Model-assisted filtering | Most images are empty or irrelevant, or the target class is rare | Medium | Towards what the model already recognises |
| Active learning | The annotation budget is small and a seed model exists | High setup | Towards the model's decision boundary |

The methods combine well: for example, filter out empty camera-trap frames, stratify the rest by camera site, and keep a random slice from every stage.

:::tip[Tip]
Every filter and every model in the selection loop shapes what the dataset can teach. Write down which images each method selected, so you can report it in the dataset card and so evaluation can be run on the random slice alone.
:::

## Processing & sampling

After collection, prepare the images before annotation:

1. **Keep the originals.** Store the files exactly as collected in restricted storage, and work on processed copies; never overwrite the original ([Formats, metadata, and versioning](../6_documentation/data-storage.md#formats-metadata-and-versioning)).
2. **Strip metadata at ingest.** Phone photos usually carry EXIF metadata, including GPS coordinates and the device model. Copy the fields you need into your metadata table, then remove them from the working copies ([Strip metadata at ingest](./visual-privacy.md#strip-metadata-at-ingest)).
3. **Fix orientation.** Apply the EXIF orientation flag to the pixels before stripping it, or boxes and masks will be drawn on a rotated image ([Coordinates and image orientation](./object-detection.md#coordinates-and-image-orientation)).
4. **Filter unusable images.** Remove or flag images that are blurred, black, overexposed, corrupted or off-topic. Decide in the guidelines whether a hard-but-usable image is kept: if users will send blurred photos, the model must see some.
5. **Remove exact and near duplicates** before splitting into training, development and test sets ([Find near-duplicates](./splits-and-duplicates.md#find-near-duplicates)).
6. **Plan the split** by site, camera, patient or collector, not by image, so that near-identical images do not end up on both sides ([Choose the grouping key](./splits-and-duplicates.md#choose-the-grouping-key)).
7. **Size the annotation set** to the research goal, budget, annotators available and timeline; the *What it will actually cost you* section of each example task page gives typical effort per image.

### Flag blurred images

Steps 2, 3 and 5 already have tested code on the pages they link to. The one check not covered elsewhere is blur. The variance of the Laplacian is a classic sharpness measure from microscope autofocusing ([Pech-Pacheco et al., 2000](../references.md#pech-pacheco-2000)): a blurred image has few sharp edges, so the variance is low.

```python
from pathlib import Path  # needs: pip install opencv-python-headless
import cv2

flags = {}
for p in sorted(Path("clean").glob("*.jpg")):
    gray = cv2.imread(str(p), cv2.IMREAD_GRAYSCALE)
    sharpness = cv2.Laplacian(gray, cv2.CV_64F).var()
    flags[p.name] = {"sharpness": sharpness, "blurry": sharpness < 100}  # tune the threshold on your pilot
```

The threshold is not universal: the score depends on image size and content, and a plain sky scores low even when sharp. Set it on a pilot sample you have looked at, and send flagged images to a person rather than deleting them automatically. The person decides whether the image is hard but usable, or should get the **Unusable** flag described in [Image-level flags](./region-guidelines.md#image-level-flags).

## Quality control

Annotation quality control (pilot, gold images, agreement, adjudication) is covered in [Annotation](./image-annotation.md#quality-control). On the data side, check four things throughout:

- **Coverage:** count images per site, device, season and class against the plan, and close gaps before annotation, not after; see [Representativeness audits](./representativeness.md).
- **Duplicates and leakage:** re-run the duplicate check whenever new images are added, and before every split.
- **Privacy:** spot-check clean copies for faces, bystanders, screens and residual metadata.
- **Class balance:** check that classes are not heavily skewed, or plan for the imbalance in sampling, evaluation and modelling.

Before handing the data to the modelling team, run a few checks that catch problems which otherwise surface as a model that "will not train":

- Open a random sample of images from every split with their labels drawn on them, through the same loader the model will use.
- Confirm that the training, validation and test sets go through the same preprocessing (resizing, colour handling, normalisation), and that it matches what any pre-trained model expects.
- Check that the validation set is large enough per class to give stable numbers; validation curves that jump from epoch to epoch often mean it is too small.
- Check that no class is missing from any split, and that shuffled batches mix classes.

## Further reading

- [Swanson et al. (2015)](../references.md#swanson-2015): how Snapshot Serengeti designed a camera-trap survey and turned volunteers' classifications into consensus labels.
- [Beery et al. (2019)](../references.md#beery-2019): a pipeline that pairs a general detector with project-specific classifiers to speed up camera-trap review.
