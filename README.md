# AI Book Persona Template

A reusable React/Vite starter for building a book-grounded AI persona. The book, persona instructions, source files, and chapter topics are configuration—not bundled content.

## Screenshot

![Book Persona Template app: glowing orb welcome hero, header pill nav, and page brightness control](./persona-screenshot.png)

## Run locally

```bash
npm install
npm run dev
```

The chat uses OpenRouter directly from the browser. Add a spend-capped API key in the app; the key is held in page memory and cleared on reload.

## Interface details

- The welcome screen shows a `CrystalizedBall` hero rendered with WebGL (`ogl`) in `src/CrystalizedBall.jsx`; adjust its `preset`, `color`, and `size` in `src/App.jsx`.
- Page brightness is a `ScrubField` chip at the bottom of the sidebar (`src/ScrubField.jsx`). Drag it or click to type a value; the range is 40–100% and the default is 100%.
- The header nav is a `PillNav` (`src/PillNav.jsx`) with New / Topics / Source / OCR actions; it folds into a menu button when the header runs out of room.

## Configure a book and persona

Edit [`src/persona.js`](./src/persona.js):

- Set `name`, `role`, and `bookTitle`.
- Write the persona's `systemPrompt` and `welcomeMessage`.
- Add discussion starters in `suggestedPrompts`.
- Add chapter/topic cards under `subjectGroups`. Each subject can include a `title`, `summary`, `description`, and optional PDF `page`.
- Add local PDF reader entries to `sources`, using a file path under `public/`, for example `{ id: "main", label: "Book", title: "Your Book", file: "/book.pdf" }`.

The starter contains no book, author portrait, source PDF, or generated book index.

## Optional local book search

Install `pdftotext` (Poppler), place a searchable PDF at `public/book.pdf`, and generate a local TF-IDF index:

```bash
npm run index:persona
```

Or pass a different PDF path:

```bash
npm run index:persona -- public/another-book.pdf
```

Then set `sourceIndex: "/persona-vector-index.json"` in `src/persona.js`. The generated PDF and index are git-ignored to avoid accidentally committing copyrighted or private source material.

## Indra OCR for scanned PDFs

The index builder automatically uses [Indra OCR](https://github.com/datalab-to/indra) when `pdftotext` finds little or no text. You can force OCR for any PDF:

```bash
python3 -m pip install indra-ocr
npm run index:persona:ocr -- public/book.pdf
```

The first Indra run downloads its OCR models. It runs on CPU and supports PDF scans and images. Indra OCR model weights use a separate license, so review the repository's license and model terms before commercial use.

## Repository

This project is hosted at [mashmalol/Ai-book-persona-Template](https://github.com/mashmalol/Ai-book-persona-Template).
