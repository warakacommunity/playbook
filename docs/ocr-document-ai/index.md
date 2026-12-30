---
ready: true
title: Document AI
last_update:
  date: 2026-12-09
  author: Tadesse Destaw
---

# Document AI

Document AI turns images of documents into machine-readable text and structure. It is where vision meets language, and for African languages it carries a special weight, because it unlocks two things at once: the printed and handwritten material that holds much of the world's African-language text, and the historical and cultural record kept in scripts that mainstream tools ignore. Optical character recognition (OCR) for African scripts lags behind Latin-script languages, held back by script complexity and scarce data ([Fidel, 2025](../references.md#fidel-2025)).

Documents arrive in many forms, from webpages and office files to digital PDFs and scanned pages, and they vary widely in layout, quality and template structure. Text-only language models miss much of this, because meaning also lives in where things sit on the page. Document AI combines computer vision and natural language processing: it extracts the text, represents it together with layout and style, and builds tasks such as layout analysis, information extraction, document question answering and classification on top ([Cui et al., 2021](../references.md#cui-2021)).

![Overview of Document AI: webpages, office files, digital PDFs and scanned images pass through text extraction into a unified representation of text, image, layout and style, which supports downstream Document AI tasks](images/index-1eg28yk1y50.png)

*Overview of Document AI, adapted from [Cui et al. (2021)](../references.md#cui-2021).*

*The fundamental structure of Document AI technology under the current deep learning framework is shown in  the above Figure , where various document types are extracted using content extraction tools (HTML/XML extraction, PDF parser, OCR, etc.) where text content, layout information, and visual image information are well-organized. In order to perform a range of downstream Document AI tasks, such as document layout analysis, visual information extraction, document visual question answering, document picture categorization, etc., large-scale deep neural networks are then pre-trained and refined. Deep learning, particularly the pre-training method represented by Convolutional Neural Networks (CNN), Graph Neural Networks (GNN), and Transformer architecture has fundamentally changed the conventional machine learning paradigm that necessitates numerous manual annotations [Cui et al., 2021](https://afriplaybook.waraka.org/references.md#cui-2021)).*

:::tip[Key points]

- OCR, handwriting recognition and layout analysis share one pipeline: source, scan, annotate, release.
- The writing system is the main challenge: diacritics, Ge'ez, Ajami, N'Ko and Tifinagh.
- Tools built for Latin or standard Arabic script do poorly here, so most of the work is building data.
- Phone-captured documents need careful capture: whole page, flat, even light, pages in order.

:::

This chapter covers three document tasks:

- **[OCR](./ocr.md)**: recognising printed text.
- **[Handwritten text recognition](./handwritten.md)**: recognising handwriting.
- **[Layout and document understanding](./layout.md)**: recovering a document's structure.

## What the three tasks share, and the African scripts that define them

All three tasks start from scanned or photographed pages and produce text or structure. They share one pipeline: source the documents, scan them to a consistent standard, annotate them against their true content, and release them with clear rights (see the [Vision overview](../sections/vision.md)).

What sets African document AI apart is the writing systems:

| Writing system | Used for (examples) | Main difficulty |
|---|---|---|
| Latin script with diacritics | Yorùbá, Hausa, many others | Tone marks and special letters change the word if dropped |
| Ge'ez (Fidel) syllabary | Amharic, Tigrinya | Large character set with many similar shapes |
| Ajami (Arabic script adapted to African languages) | Hausa, Fulfulde | Extra letters and conventions not in standard Arabic |
| Other scripts | N'Ko, Tifinagh | Few OCR tools or datasets |

Tools built for Latin or even standard Arabic perform poorly on these scripts. African document AI is therefore largely a project of building the data these scripts never had.

Two recent datasets show the way:

- **Fidel** assembled a large Amharic OCR corpus spanning printed, handwritten and synthetic text ([Fidel, 2025](../references.md#fidel-2025)).
- **Ajami HTR** built a handwritten-text dataset for Ajami manuscripts in Fulfulde and Hausa, bringing a previously digitally invisible script into reach ([Ajami HTR, 2025](../references.md#ajami-htr-2025)).

## Documents photographed on phones

Contributors often capture documents with a phone rather than a scanner. Treat one document as one unit: keep all its pages together, photographed in reading order.

- **Resolution.** Photograph at a higher resolution than you would use for ordinary field photos. Small diacritics and fine strokes in dense scripts are easily lost.
- **Capture.** Lay each page flat, light it evenly without flash glare or the photographer's shadow, and keep the whole page in frame.
- **Metadata.** Record with each document its type (letter, ledger, gazette, manuscript), its languages and script, and whether it is printed, handwritten or both. This lets you route pages later to [OCR](./ocr.md), [handwritten text recognition](./handwritten.md) or [layout](./layout.md) work.
- **Orientation and location.** Apply each photo's stored rotation and handle its location metadata as described in [Scene text](./ocr.md#scene-text).

The general field-capture practice is in the [Vision overview](../sections/vision.md).
