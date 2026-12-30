---
sidebar_position: 3
ready: true
last_update:
  date: 2026-11-29
  author: Shamsuddeen Hassan Muhammad
---

# How to Contribute

You do not need to be an expert or a researcher to contribute to this playbook. Volunteers, students, community organizers, and professionals are all welcome to contribute. You also do not need to write a whole chapter. Fixing a typo, sharing what worked on a real project, or translating a page all count. This page walks you through every way to contribute, from a one-line fix to a full chapter, step by step.

:::tip[Key points]

- Anyone can contribute: a typo fix, a case study, an example or a translation all count.
- Text edits, on one page or several: use the online editor; no setup needed.
- Finish all your edits before you submit: each submission creates one pull request.
- New chapters or large changes: open an issue, then fork, build locally and open a pull request.
- Write plainly and cite only real, verifiable sources.

:::

## Ways to contribute

- **Fix or improve a page**: correct an error, clarify a sentence, or add a missing reference.
- **Write a chapter or section**: address a topic or gap the playbook does not yet cover.
- **Share a case study**: describe your experience with a real project, including what went wrong.
- **Add an example**: share a real, verifiable dataset or paper that illustrates a point.
- **Translate a page**: translate content into Hausa, Amharic, Swahili, French, Portuguese, or another language.
- **Open a discussion**: ask a question or challenge an approach. Disagreement makes the guide better.

Everything lives in one repository: [github.com/warakacommunity/playbook](https://github.com/warakacommunity/playbook).

## Pick the path that fits your change

There are three ways to contribute, from the quickest to the most hands-on, which requires working with the repository on your own computer. Choose by how big your change is, not by how experienced you are.

| If you want to… | Use… | Needs |
|------|------|-------|
| Fix or edit text on one page or several | **The online editor** (below) | A GitHub account and a fork (the editor guides you) |
| Make a small change to one file | **GitHub's web editor** | A GitHub account |
| Write a chapter, or make large changes you want to preview | **Fork and pull request** | Git on your computer |

---

## Path 1: Edit on the site (easiest)

Best for fixing typos, rewording sentences, or adding links, on one page or several. You never leave the browser.

1. Open the **[online editor](/?contribute=1)**.
2. Sign in with GitHub when prompted. One authorizes you securely on GitHub, so nothing is ever typed into this site. This lets us credit your work and open the change under your name.
3. Click **✎** next to a page, make your edit, and click **Save to changes**. The page is added to the **Pending changes** list.
4. Repeat step 3 for every other page you want to change. If you move to another page without saving, the editor automatically adds your changes to the list for you.
5. When you have finished **all** your edits, click **Submit as one PR** (the button also shows how many files are waiting).
6. The editor lists every changed file and asks if you are sure. Choose **Keep editing** if you want to change more. If you are done, choose **Yes, I'm done: create the pull request**.

All the files in the list go into **one** pull request. None of your edits are sent to GitHub before you confirm in step 6. A maintainer reviews the pull request and merges it.

:::warning[Finish all your edits before you submit]

Each submission creates its own pull request. Anything you change later goes into a new, separate one. The editor always starts from the published version of a page, so it does not show edits from a pull request that is still waiting for review. If you need to change the same page again, wait until the first pull request is merged.

:::

A few things to know:

- **Your fork.** If you cannot write to the main repository, the editor asks you to [fork it](https://github.com/warakacommunity/playbook/fork) the first time you submit. Wait a few seconds after forking, click **Retry** and confirm. Your pending changes are kept. Each submission goes on its own branch in your fork.
- **Taking a break.** Pending changes are stored in your browser, so you can close the editor and continue later on the same device and browser. They are lost if you clear the site's data or use a private window.
- **Changing your mind.** Click **↩** next to a file to drop it from the list, or **Clear all** to start again.
- **If a page changed while you were editing.** The editor warns you before you submit, so that you do not undo someone else's work.

:::note

If **Contribute** opens a new tab on `afriplaybook.waraka.org`, that is expected. GitHub sign-in runs on the project's editing site. It opens the same chapter you were reading, so just sign in and edit there.

:::

## Path 2: Edit one file on GitHub

Best for a small change to a single file when you would rather work on GitHub directly.

1. Find the file in the repository. Chapters live under [`docs/`](https://github.com/warakacommunity/playbook/tree/main/docs).
2. Click the **pencil icon** (Edit this file) at the top right of the file.
3. Make your change. GitHub creates a fork for you if you do not have write access.
4. At the bottom, write a short description and click **Propose changes**.
5. Click **Create pull request**.

## Path 3: Fork and pull request (for chapters and larger changes)

Best for adding a new chapter or making large changes that you want to preview before submitting. This path requires [git](https://git-scm.com/) and [Node.js 22](https://nodejs.org/) to be installed on your computer. Even if you are new to git, you can follow these steps.

### Step 1: Open an issue first

Before writing a chapter, [open an issue](https://github.com/warakacommunity/playbook/issues/new) describing what you plan to add. This avoids two people writing the same thing and lets maintainers point you in the right direction.

### Step 2: Fork and clone

Open [the repository](https://github.com/warakacommunity/playbook) and click **Fork** (top right). Then clone your fork:

```bash
git clone https://github.com/<your-username>/playbook.git
cd playbook
```

### Step 3: Install and run locally

You need Node.js 22 and Yarn 1.x (install it with `npm install -g yarn`). Use Yarn, not npm, so you get the exact versions the project is tested with.

```bash
yarn install --frozen-lockfile
yarn start       # opens a live preview at http://localhost:3000
```

The preview reloads as you edit, so you can see your change immediately.

### Step 4: Create a branch

Never work on `main` directly. Create a branch named for your change:

```bash
git checkout -b chapter/your-topic-slug
```

### Step 5: Add or edit your content

Chapters are Markdown files under `docs/`, grouped into folders by topic. To add a page, create a new `.md` file in the right folder and start it with frontmatter:

```markdown
---
title: Your Chapter Title
ready: true
---

# Your Chapter Title

Your content here.
```

Leave `ready: true` out while the page is still being written: until it is there, the site shows an "In development" placeholder instead of the page body. The "Last updated" date and author are filled in automatically from git history, so you do not need to add them.


### Step 6: Add the page to the sidebar

The sidebar is listed explicitly in `sidebars.js`, so a new page does not appear until you add it there. Find the chapter it belongs to and add the page's id (its path under `docs/`, without the extension or number prefix, e.g. `'image-data/keypoints'`) in the position you want. Editing an existing page needs no sidebar change.

### Step 7: Preview your change

Check your page in the running preview (`http://localhost:3000`). Read it on a narrow window too; most contributors read on a phone.

### Step 8: Run the build

This catches broken links and other errors before you open a pull request:

```bash
yarn build
```

Fix anything it flags. A clean build is the main thing reviewers check for.

### Step 9: Commit and push

```bash
git add .
git commit -m "Add chapter on <your topic>"
git push origin chapter/your-topic-slug
```

### Step 10: Open a pull request

1. Go to your fork on GitHub and click **Compare & pull request**.
2. Write a short description of what you added and why. Link the issue from Step 1.
3. Click **Create pull request**.

A maintainer will review it, suggest any changes, and merge it once it is ready.

## Writing guidelines

Every contribution should follow these guidelines:

- **Write plainly.** Use short sentences, active voice, and one idea per paragraph. Explain jargon the first time you use it.
- **Cite real sources.** Every claim and example must point to a real, verifiable paper, dataset, or project. Never include an invented or unchecked citation.

For guidance on structuring a page, adding sections and subsections, and using the coloured callout boxes (in **Markdown or Word**), see [How to Write a Chapter](./how-to-write.md). For the full style rules and deeper repository details, see [CONTRIBUTING.md](https://github.com/warakacommunity/playbook/blob/main/CONTRIBUTING.md).

## Translating a page

Translations are maintained by the community. Use the language switcher in the top-right of the navbar to see which languages exist, and see [CONTRIBUTING.md](https://github.com/warakacommunity/playbook/blob/main/CONTRIBUTING.md) for how the translation files are organised.

## Get help

- **Questions or ideas:** [GitHub Discussions](https://github.com/warakacommunity/playbook/discussions)
- **Chat with the community:** [Discord](https://discord.gg/ChNPHV2PPS)
- **Found a bug:** [open an issue](https://github.com/warakacommunity/playbook/issues/new)

See the people who have contributed so far on the [Contributors](./contributors.mdx) page.
