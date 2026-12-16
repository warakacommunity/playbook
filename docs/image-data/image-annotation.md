---
sidebar_position: 12
title: Image Annotation
sidebar_label: "Image Annotation"
ready: false
last_update:
  date: 2026-12-09
  author: Melat Desta Ilmeya
---

# Image Annotation

This page covers the human side of building an image dataset: **who** annotates (recruitment and well-being), **with what** (tools and model assistance), what exactly they produce (**task specification**), and how to keep labels trustworthy (**agreement** and **quality control**). It applies to [classification](./classification.md), [object detection](./object-detection.md) and [segmentation](./segmentation.md); the example task pages add what is specific to each.

:::tip[Key points]

- Match annotators to the domain: everyday objects suit trained non-experts, while medical, veterinary and crop-disease labels need experts or expert review.
- Warn annotators about distressing images, ask for opt-in, and let them skip without penalty.
- Choose the tool by annotation shape, data sensitivity, connectivity and export format; keep sensitive images on a self-hosted tool.
- Use model assistance (Segment Anything, open-vocabulary detectors) to draft, never to decide; keep a blind slice labelled from scratch.
- Measure agreement with a metric that matches the shape: kappa or alpha for classes, matched IoU for boxes, per-class IoU or Dice for masks.
- Merge several annotators' work with a stated rule, and send ties and poor overlaps to adjudication.

:::

## Choosing annotators

As with text, the quality and consistency of annotators matter more than their number. What "quality" means depends on the domain:

- **Everyday scenes and objects** (vehicles, buildings, people, household items) can be labelled by trained non-experts. Local knowledge still matters: someone who knows the area recognises a *bajaj* or a local house type that an outsider would mislabel.
- **Wildlife and ecology** can work with large volunteer groups when each image is seen by several people. In Snapshot Serengeti, volunteers' answers were aggregated into a consensus label for each image ([Swanson et al., 2015](../references.md#swanson-2015)), and the crowdsourced consensus reached 96.6% accuracy against an expert-labelled gold set ([Norouzzadeh et al., 2018](../references.md#norouzzadeh-2018)).
- **Medical, veterinary and plant-disease images** need domain experts, such as clinicians, pathologists, veterinarians or plant pathologists, either as annotators or as reviewers of every label. A non-expert can outline a leaf; only an expert can say which disease the lesion shows.

A common and cost-effective design is a **two-tier team**: trained non-experts draw boxes and outlines, and experts assign or check the diagnostic class.

:::tip[Tip]
Use a short qualification round on images whose labels you already trust, before the main task. Score it per class, because an annotator can be reliable on common classes and poor on the rare one you care most about. The round also shows whether the guidelines are clear enough to follow.
:::

**Before annotation begins, screen annotators for:**

- Accuracy on a qualification set of the actual task (drawing, not only choosing labels).
- Domain knowledge, where the label depends on it.
- Ability to follow the box and region rules consistently.
- The device they will work on: screen size and resolution matter for fine outlines.
- Comfort with distressing images, where the data contains them.
- Availability for training and calibration.

For the recruitment funnel, see [Build the team](../project-management/index.md#5-build-the-team).

## Annotator safety & well-being

Image data can be far more upsetting than text: wounds and skin conditions, injured or dead animals, accident and disaster scenes, or violence captured incidentally. Screen for comfort with this content, show a content warning and ask for opt-in before the task starts, allow skips without penalty, limit exposure per session and offer support. The full set of safeguards is in [Protect annotators from harmful content](../3_annotation-design/annotation-task-design.md#protect-annotators-from-harmful-content).

Annotators also see the people in your images. Show them only what the task needs: blur faces and number plates that are not the object of annotation, and remove file metadata before images reach the tool ([Visual privacy](./visual-privacy.md#strip-metadata-at-ingest)).

## Annotation tools

There is no single best tool. Judge candidates against your task, team and conditions with [A checklist for choosing a tool](../6_documentation/tooling.md#a-checklist-for-choosing-a-tool). The image-specific checks on shapes, editing and export are on the example task pages ([segmentation tool and export checks](./segmentation.md#tool-and-export-checks)) and in the *Two practical cautions* box under [Choosing the annotation shape](./index.md#choosing-the-annotation-shape) on the overview. Add two more:

1. **Model assistance.** Can the tool run a segmentation or detection model to draft annotations, and can that model run on your own server?
2. **Connectivity.** Can annotators work on slow or intermittent connections, and on the devices they have?

### Crowdsourcing and citizen-science platforms

Crowdsourcing marketplaces give access to a large remote workforce for everyday categories; the platforms and trade-offs are the same as for text (see [Crowdsourcing platforms](../11_text-classification/annotation.md#crowdsourcing-platforms)). Citizen-science platforms such as Zooniverse suit projects the public wants to help with, such as wildlife: Snapshot Serengeti ran on one ([Swanson et al., 2015](../references.md#swanson-2015)). Both send your images to an external service, so neither suits personal or medical data.

### In-house (self-hosted) tools

Self-hosted tools keep the images on your own server and let you choose exactly who annotates. They are the default for sensitive data, expert annotation and African-language label sets.

| Tool | Good for | Notes |
|---|---|---|
| [CVAT](https://github.com/cvat-ai/cvat) | Boxes, polygons, masks, keypoints and video tracks | Built-in AI tools: Segment Anything as an interactive mask tool, detectors for pre-labelling, and trackers for video ([CVAT.ai, n.d.](../references.md#cvat-ai-tools)) |
| [Label Studio](https://labelstud.io/) | Mixed projects (images with text or audio), classification, boxes and brush masks | Configurable interface; models connect through a separate machine-learning backend |
| [VGG Image Annotator (VIA)](https://www.robots.ox.ac.uk/~vgg/software/via/) | Small projects and offline work | A single self-contained HTML page under 400 KB that runs in a web browser with no installation ([Dutta and Zisserman, 2019](../references.md#dutta-2019)) |

**Trade-offs.** Self-hosted tools need setup, hosting and maintenance, and throughput is limited by your team. A tool that runs models also needs a GPU, or patience on a CPU.

### Lightweight options for small datasets

For a pilot or a small classification set, a dedicated platform may be unnecessary. Annotators can sort images into one folder per class, or fill in a spreadsheet with one row per image ID and a dropdown for the class. VIA works offline from a single file, which makes it practical where connectivity is poor. These options lack review and quality-control features, so move to a full tool once the guidelines are stable.

## Model-assisted annotation

Drawing is the slowest part of image annotation, and it is where models now help most. The rules for using model drafts safely (a hand-labelled seed, a blind slice labelled from scratch, review that does not rubber-stamp, and records of what the model did) are in [Model-assisted annotation](../3_annotation-design/model-assisted-annotation.md#images-and-video-masks-boxes-and-tracks). The current tools fall into three groups:

- **Click-to-mask (promptable segmentation).** The annotator clicks on an object or draws a box, and a Segment Anything (SAM) model returns a mask to refine ([Kirillov et al., 2023](../references.md#kirillov-2023)); the time this saves is given in [Choosing the annotation shape](./index.md#choosing-the-annotation-shape). SAM 2 extends this to video, carrying a mask from frame to frame ([Ravi et al., 2024](../references.md#ravi-2024)).
- **Text-prompted detection and segmentation.** Open-vocabulary detectors such as Grounding DINO draw boxes for any category named in a prompt ([Liu et al., 2024](../references.md#liu-2024-groundingdino)). SAM 3 goes further: given a short noun phrase such as "yellow school bus" or an example image region, it returns a mask for every matching object in the image or video ([Carion et al., 2025](../references.md#carion-2025)). For a new category, this can pre-label a whole batch in one pass.
- **Detector pre-labels from your own model.** Once a few hundred images are labelled, train a detector or segmenter on them and use its predictions as drafts for the next batch.

:::warning[Check the model on your images first]
These models are trained mostly on everyday photographs, and their quality drops on medical, aerial and other unusual imagery ([Known limitations to watch for](./segmentation.md#known-limitations-to-watch-for)). Domain-tuned variants help: MedSAM fine-tuned SAM on 1,570,263 medical image–mask pairs across 10 imaging modalities ([Ma et al., 2024](../references.md#ma-2024-medsam)). Pilot the model on your own images, time the corrections, and compare its drafts with masks drawn from scratch before you let it into the main workflow.
:::

## Specifying the labelling task

Write down exactly what the annotator sees and what they may enter, then configure the tool to match. Each example task page has its own specification table: [classification](./classification.md#annotation-and-evaluation), [object detection](./object-detection.md#annotation-and-evaluation) and [segmentation](./segmentation.md#annotation-and-evaluation). Two rules apply to all of them: give annotators an explicit *unusable* or *unsure* option instead of forcing a class, and make "no objects in this image" an explicit answer, so an empty image is not confused with an unfinished one. Keep these states separate in the export, as [Image-level flags](./region-guidelines.md#image-level-flags) explains.

Keep the imported data simple: one record per image with a stable identifier, the file name, and the capture metadata the annotator may need. Make sure the export keeps each annotator's work separately. COCO JSON is the most widely supported exchange format; it stores boxes as `[x, y, width, height]` from the top-left corner, and masks as polygons or run-length encoding ([COCO Consortium, n.d.-a](../references.md#coco-format)). One annotator's box on one image could look like this:

```json
{
  "images": [{"id": 17, "file_name": "tz-site04-000123.jpg", "width": 1920, "height": 1080}],
  "categories": [{"id": 1, "name": "cattle"}, {"id": 2, "name": "goat"}],
  "annotations": [
    {"id": 501, "image_id": 17, "category_id": 1,
     "bbox": [412.0, 300.5, 180.0, 122.0], "area": 21960.0, "iscrowd": 0,
     "attributes": {"annotator": "annotator_03", "occluded": false, "truncated": false}}
  ]
}
```

COCO has no standard field for the annotator, so put it in the annotation's attributes, as above, or export one file per annotator. Converting between COCO, YOLO, PASCAL VOC and mask images is error-prone; follow [Formats and merging](./formats-and-merging.md#coordinate-conventions-that-break-conversions) and run a round-trip check before the pilot.

## Inter-annotator agreement

Agreement shows whether the guidelines can be applied consistently. For choosing a metric, reading scores and what to report, see [Measure inter-annotator agreement](../4_data-quality/index.md#measure-inter-annotator-agreement). For images, the metric depends on the annotation shape ([Match the metric to the annotation shape](../4_data-quality/index.md#match-the-metric-to-the-annotation-shape)):

| Shape | Agreement measure | Details |
|---|---|---|
| Image-level class | Cohen's kappa (two annotators), Fleiss' kappa or Krippendorff's alpha (more) | Same as text classification: [Annotation](../11_text-classification/annotation.md#inter-annotator-agreement) |
| Boxes | Match boxes one-to-one at an IoU threshold (often 0.5), then report matched, missed and wrongly labelled objects, or F1 between annotators | [Agreement when an image has many objects](./object-detection.md#agreement-when-an-image-has-many-objects) |
| Masks and polygons | IoU or Dice between annotators, per class; a boundary measure where edges matter | [Measure overlap, class by class](./segmentation.md#measure-overlap-class-by-class) |

Overlap scores punish small objects harder than large ones, so report agreement by object size or per class, and read low scores on fuzzy boundaries (lesions, water, smoke) as a sign of genuine ambiguity before treating them as error. Metrics Reloaded gives problem-driven guidance on choosing image metrics and lists the pitfalls of each ([Maier-Hein et al., 2024](../references.md#maier-hein-2024)).

## Quality control

Control annotation quality before and during annotation, in this order: pilot annotation, guideline revision, main annotation, gold checks, disagreement review, adjudication and release.

### Pilot annotation

Run a pilot on a small, representative set, including the hard images: night shots, crowds, partial objects, blur and rare classes. Time each annotation, measure agreement, and add worked examples of the disputed cases to the guidelines ([Pilot, measure and revise](./region-guidelines.md#pilot-measure-and-revise)). If you use model drafts, pilot with and without them.

### Control (gold-standard) images

Mix images with trusted labels into the stream without flagging them, and score each annotator per class. For boxes and masks, score against gold with the same matching rules you use for agreement, so a slightly loose box is not counted as a miss ([Use gold data and control checks](../4_data-quality/index.md#use-gold-data-and-control-checks)). Decide in advance how you will act on low scores, and act fairly ([Act on annotator signals fairly](../4_data-quality/index.md#act-on-annotator-signals-fairly)).

### Number of annotators and final labels

Every image does not need several annotators. Overlap a sample to measure agreement, and send the rest to single annotators plus review ([Overlap a sample, not everything](../3_annotation-design/workflow-adjudication.md#overlap-a-sample-not-everything)). Where several annotators did label the same image, merge their work with a stated rule:

- **Classes:** majority vote, with ties sent to adjudication, exactly as for text ([Number of annotators and final labels](../11_text-classification/annotation.md#number-of-annotators-and-final-labels)). Snapshot Serengeti turned many volunteers' answers into one consensus label per image and published a measure of agreement alongside it ([Swanson et al., 2015](../references.md#swanson-2015)); keep that agreement score in your release too.
- **Boxes and masks:** match the shapes across annotators, then keep what a majority found and fuse the coordinates or pixels; the methods, including weighted boxes fusion and STAPLE, are in [Merging boxes from several annotators](./formats-and-merging.md#merging-boxes-from-several-annotators) and [Merging masks from several annotators](./formats-and-merging.md#merging-masks-from-several-annotators).

Record every adjudication decision with its reason, and release each annotator's original annotations alongside the merged ones, so that others can choose their own aggregation.

### Audit the test set

Errors in the test set are the most expensive kind, because every model is judged against them. Widely used benchmarks are not clean: test-set label errors in ten popular datasets ranged from 0.15% to 10.12%, an average of at least 3.3% ([Northcutt et al., 2021](../references.md#northcutt-2021)). Label errors also hide model failures: when a model reaches 95% and the rest is dismissed as label noise, some of that remainder is genuine model error ([Vendrow et al., 2025](../references.md#vendrow-2025)).

Before release, have every test image reviewed a second time, by an expert where the label needs one. Fix wrong labels, remove or mark images that are genuinely ambiguous, and record what changed. A smaller test set you can trust is worth more than a larger one you cannot.

## Further reading

- [Kirillov et al. (2023)](../references.md#kirillov-2023), [Ravi et al. (2024)](../references.md#ravi-2024) and [Carion et al. (2025)](../references.md#carion-2025): the Segment Anything papers, including the data engines that show how model-in-the-loop annotation was organised at scale.
- [Maier-Hein et al. (2024)](../references.md#maier-hein-2024): Metrics Reloaded, choosing classification, detection and segmentation metrics to fit the problem.
- [Swanson et al. (2015)](../references.md#swanson-2015): consensus labels from many volunteers for an African camera-trap survey.
