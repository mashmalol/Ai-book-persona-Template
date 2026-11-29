import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tokenize } from "../src/personaSearch.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const forceIndra = process.argv.includes("--ocr");
const input = process.argv.slice(2).find((argument) => !argument.startsWith("--")) ?? "public/book.pdf";
const pdfPath = resolve(root, input);
const outputPath = resolve(root, "public/persona-vector-index.json");

function makeChunks(pages) {
  const chunks = [];
  const windowSize = 180;
  const overlap = 35;

  pages.forEach((pageText, pageIndex) => {
    const words = pageText.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return;

    for (let start = 0; start < words.length; start += windowSize - overlap) {
      const text = words.slice(start, start + windowSize).join(" ");
      if (text.trim().length > 100) chunks.push({ page: pageIndex + 1, text });
    }
  });
  return chunks;
}

function hasReadablePdfText(text) {
  const pages = text.split("\f");
  if (!pages.length) return false;
  const sparsePages = pages.filter((page) => (page.match(/\p{L}|\p{N}/gu) ?? []).length < 40).length;
  return pages.some((page) => (page.match(/\p{L}|\p{N}/gu) ?? []).length >= 40)
    && sparsePages / pages.length < 0.3;
}

function extractWithIndra() {
  let jsonLines;
  try {
    jsonLines = execFileSync(
      "indra-ocr",
      [pdfPath, "--format", "json", "--mode", "ocr", "--cores", "1"],
      { encoding: "utf8", maxBuffer: 100 * 1024 * 1024 },
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown error";
    throw new Error(
      `Indra OCR could not read ${pdfPath}. Install it with "python3 -m pip install indra-ocr". ${detail}`,
    );
  }

  const pages = [];
  for (const line of jsonLines.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const page = JSON.parse(line);
    const pageIndex = Number.isInteger(page.page) ? page.page : pages.length;
    const text = page.markdown?.trim()
      || page.lines?.map((item) => item.text).filter(Boolean).join("\n")
      || "";
    pages[pageIndex] = text;
  }
  return pages;
}

let pages;
let extractionMethod = "pdftotext";

if (forceIndra) {
  pages = extractWithIndra();
  extractionMethod = "indra";
} else {
  const pdfText = execFileSync("pdftotext", ["-layout", pdfPath, "-"], {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });

  if (hasReadablePdfText(pdfText)) {
    pages = pdfText.split("\f");
  } else {
    try {
      pages = extractWithIndra();
      extractionMethod = "indra";
    } catch (error) {
      if ((pdfText.match(/\p{L}|\p{N}/gu) ?? []).length === 0) throw error;
      pages = pdfText.split("\f");
    }
  }
}

const chunks = makeChunks(pages);
if (!chunks.length) {
  throw new Error(`No searchable text was extracted from ${pdfPath}.`);
}

const tokenizedChunks = chunks.map((chunk) => tokenize(chunk.text));
const documentFrequency = new Map();
for (const terms of tokenizedChunks) {
  for (const term of new Set(terms)) {
    documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
  }
}

const vocabulary = [...documentFrequency.keys()].sort();
const termIndex = new Map(vocabulary.map((term, index) => [term, index]));
const idf = vocabulary.map((term) =>
  Math.log((chunks.length + 1) / (documentFrequency.get(term) + 1)) + 1,
);

const documents = chunks.map((chunk, index) => {
  const frequencies = new Map();
  for (const term of tokenizedChunks[index]) {
    frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
  }

  const weighted = [...frequencies].map(([term, count]) => {
    const position = termIndex.get(term);
    return [position, (1 + Math.log(count)) * idf[position]];
  });
  const norm = Math.sqrt(weighted.reduce((sum, [, weight]) => sum + weight * weight, 0)) || 1;
  return {
    page: chunk.page,
    text: chunk.text,
    vector: weighted.map(([position, weight]) => [position, Number((weight / norm).toFixed(6))]),
  };
});

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(
  outputPath,
  `${JSON.stringify({
    version: 1,
    method: "local-tfidf-cosine",
    source: basename(pdfPath),
    chunkCount: documents.length,
    extractionMethod,
    vocabulary,
    idf,
    documents,
  })}\n`,
);

console.log(`Saved ${documents.length} searchable chunks (${vocabulary.length} terms) to ${outputPath}`);
