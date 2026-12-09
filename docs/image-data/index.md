---
ready: true
title: Image Data
last_update:
  date: 2026-11-26
  author: Tadesse Destaw
---
# Image Data

Image data covers the vision tasks where the input is a still picture: deciding what an image shows, locating objects within it, and outlining their exact shapes. Computer vision is less language-dependent than the rest of this playbook, but it is no less African, because the questions that matter on the continent are specific to it. A survey of computer-vision research in Africa found forests, plants and agriculture to be the most prominent applications, with medical imaging also among the recurring topics. Researchers named limited access to African datasets as one of the main barriers, the same data scarcity that limits African NLP ([State of CV in Africa, 2024](../references.md#cv-africa-2024)).

:::tip[Key points]

- Image tasks differ in how finely they label, but share one pipeline: deployment, rights, capture, scheme, agreement, testing, licence.
- Agriculture, health and the environment are the high-value African domains, and open labelled data there is scarce.
- Widely used image collections under-represent Africa, so models trained on them do worse on African images.
- Test on new sites and seasons, not only held-out images: models that do well where they were trained often fail where they were not.
- Choose the cheapest annotation shape that still gives the measurement you need; changing it later means re-annotating.
- Name one shape per class, and check that it survives export to your release format.

:::

This chapter walks through an image dataset project from start to finish:

- [Collecting & preparing image data](./collecting-preparing-image-data.md): sources, capture protocols, selection, cleaning and deduplication.
- [Annotation](./image-annotation.md): annotators, tools, model-assisted labelling, agreement and quality control.
- Example tasks: [classification](./classification.md) (a label for the whole image), [object detection](./object-detection.md) (boxes around objects), [segmentation](./segmentation.md) (outlines pixel by pixel) and [keypoints and pose](./keypoints-pose.md) (named points and skeletons on people, animals and plants).

## What the three tasks share

The tasks differ in how finely they label an image, but the pipeline around them is the same:

1. Define where and by whom the model will be used: places, devices, seasons and the classes that matter there.
2. Source images you have the right to use, with attention to consent where people are identifiable.
3. Capture or scan to a consistent standard.
4. Annotate with a clear scheme and locally knowledgeable annotators.
5. Measure agreement.
6. Test on sites, devices or seasons the model has not seen, not only on held-out images.
7. Release under a clear licence.

The [Vision overview](../sections/vision.md), [Annotation Design](../3_annotation-design/annotation-task-design.md) and [Data Governance](../data-governance/index.md) chapters cover these steps. Three African realities run through all three tasks:

- **The high-value domains lack open data.** Agriculture, health and the environment matter most, and open labelled data there has been scarce. The LacunaLabels crop-field boundary set was built because annual maps of African crop fields did not exist ([Estes et al., 2024](../references.md#estes-2024)). The first release of the LandCoverNet land-cover set covered the African continent, in response to a lack of open training data that represents the geographic diversity of land cover ([Alemohammad and Booth, 2020](../references.md#alemohammad-2020)).
- **Common image collections are skewed.** Widely used collections lean towards North America and Europe, and recognition systems trained on them do worse on images from poorer and African households ([Shankar et al., 2017](../references.md#shankar-2017); [DeVries et al., 2019](../references.md#devries-2019)).
- **Images of people are personal data.** They carry the same likeness and consent obligations as voices do, so faces, locations and identifiable settings need the same governance care as any personal data. Removing GPS metadata does not remove the place: models can estimate where a photo was taken from its content alone [(Dufour et al., 2025)]((Dufour et al., 2025)) , so treat the location of sensitive sites as recoverable.

## Questions to settle before collecting

Answer these in writing before the first image is collected. They decide the label set, the sampling plan and the test sets, and they are much harder to change later:

1. Which task, and which annotation shape? See Choosing the annotation shape below.
2. Where and how will the model be used? Which places, devices, seasons and capture conditions; and whether it must work on sites it has never seen ([Test in-distribution and out-of-distribution](./splits-and-duplicates.md#test-in-distribution-and-out-of-distribution)).
3. Who will use it, and for which classes? A model for one national park does not need every species on the continent, and a clinic in one region does not need every skin condition. Deployment-specific training data can beat using everything available ([Hulkund et al., 2025](https://afriplaybook.waraka.org/references.md#hulkund-2025)), so define the label set from the deployment, not from the largest open dataset.
4. How will the images be labelled, and by whom? Non-experts, experts, or both; see [Choosing annotators](./image-annotation.md#choosing-annotators).
5. How will results be judged, and which errors matter most? A missed diseased plant and a false alarm rarely cost the same; decide which metric and which classes the release decision rests on.

## [Choosing the annotation shape](#choosing-the-annotation-shape)

Before any of the three tasks starts, decide what shape annotators will draw. The shape fixes what the dataset can measure, and it is expensive to change. A polygon can always be reduced to a box later, but a box can never be turned back into the outline it skipped. Switching to a richer shape after annotation therefore means annotating again.

Choose the cheapest shape that still carries the measurement your downstream task needs, write it into the guidelines, and test it in the pilot.

| Shape | Use it for | Precision | Effort |
|---|---|---|---|
| Image-level label | Presence only: is there a diseased leaf in this photo? | None on location | Lowest |
| Box | Counting and locating objects | Rough extent | Low |
| Rotated box | Elongated objects at an angle (boats, buildings in aerial images) | Tighter than a box | Low to medium |
| Ellipse | Round objects (cells, fruit, tree crowns) | Good for round shapes | Low to medium |
| Polygon | Objects with crisp edges (fields, rooftops) | High | Medium to high |
| Pixel mask | Diffuse regions (lesions, water, burnt land); exact areas | Highest | High |
| Open polyline | Linear features: roads, rivers, field edges, cracks | High along the line | Medium |
| Branching skeleton | Networks: roots, leaf veins, drainage | High along the branches | High |
| Keypoints | Landmarks and pose: joints, hand shape, the tips of a leaf | Exact points | Medium |

The effort column assumes shapes drawn by hand. Model assistance narrows the gap: in the Segment Anything data engine, the average time per mask fell from 34 to 14 seconds as the model was retrained on annotators' corrections ([Kirillov et al., 2023](https://afriplaybook.waraka.org/references.md#kirillov-2023)), and extreme clicking cut box drawing to about 7 seconds ([Papadopoulos et al., 2017](https://afriplaybook.waraka.org/references.md#papadopoulos-2017)). Pilot the shape with the tool you will actually use before deciding it is too expensive; see [Model-assisted annotation](./image-annotation.md#model-assisted-annotation).

A few questions settle most choices:

- **What will be computed from the annotation?** Presence needs a label; a count needs a box, or one point per object; an area needs an ellipse, polygon or mask; a length needs a polyline. If nobody will use the exact outline, do not spend annotation effort on it.
- **What do the objects look like?** A box around a long diagonal object is mostly background, which is why rotated boxes exist; a box around a round fruit overstates its size, which is why ellipses exist. Polygons suit crisp edges, while masks suit regions whose edges fade, where a polygon would force a hard line through a gradient.
- **How crowded are the images?** In dense scenes, such as a herd seen from a drone, boxes overlap heavily and a single point or a small keypoint set per object can be faster and less ambiguous.
- **What does your evaluation expect?** The [object detection](./object-detection.md) page scores boxes with mAP, the [segmentation](./segmentation.md) page scores masks with mean IoU (mIoU), and keypoints are scored with a size-normalised distance such as Object Keypoint Similarity (see [Keypoints and pose](./keypoints-pose.md#agreement-and-evaluation)). Pick the shape whose standard metric matches the claim you want to make, and record it in the dataset card.

:::warning[Two practical cautions]

- **Check export before the pilot.** Not every annotation tool supports every shape, and some export rotated boxes, ellipses or polylines in their own formats. Confirm that the shape survives export to your release format before the pilot, not after.
- **One shape per class.** Mixing shapes for the same class (boxes from one annotator, polygons from another) makes agreement and evaluation incomparable. The guidelines should name one shape per class.

:::

## More on image data

The task pages above assume ordinary photos annotated one at a time. These pages cover the practices that cut across all of them:

- **[Box and region rules](./region-guidelines.md)**: written rules for box tightness, occlusion, truncation, minimum size, crowds, ignore regions and unusable images, ready to copy into your guidelines.
- **[Large and geo-referenced imagery](./large-imagery.md)**: annotating satellite, drone and other very large images with zoom and tiling, keeping labels tied to ground coordinates, and the licences that come with satellite data.
- **[Visual privacy](./visual-privacy.md)**: faces, bystanders, number plates, screens and file metadata, and how to keep them out at capture, strip them at ingest and redact or withhold them at release.
- **[Representativeness audits](./representativeness.md)**: counting what your images cover (places, people, lighting, devices and classes) against the population the model is for, and reporting the gaps.
- **[Splits and near-duplicates](./splits-and-duplicates.md)**: finding copies and near-copies of images, splitting by site, subject or video so the test set does not leak, and testing in-distribution and out-of-distribution.
- **[Formats and merging](./formats-and-merging.md)**: converting between COCO, YOLO, PASCAL VOC, mask images and tracking formats without corrupting coordinates, and combining boxes and masks from several annotators.

## Further reading

- [State of CV in Africa (2024)](../references.md#cv-africa-2024): *The State of Computer Vision Research in Africa*, a survey of where African computer-vision work concentrates and what holds it back.
- [Shankar et al. (2017)](../references.md#shankar-2017) and [DeVries et al. (2019)](../references.md#devries-2019): how the geographic skew of image datasets shows up as lower accuracy on images from under-represented places.
- [Maier-Hein et al. (2024)](../references.md#maier-hein-2024): Metrics Reloaded, recommendations for choosing classification, detection and segmentation metrics to fit the problem, with the pitfalls of each.
- [Koh et al. (2021)](Koh et al. (2021) and [Beery et al. (2018)](Beery et al. (2018) : WILDS and Recognition in Terra Incognita, on how image models lose accuracy at new camera sites, hospitals and regions.
