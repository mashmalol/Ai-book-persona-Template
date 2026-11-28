import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tokenize } from "../src/personaSearch.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const input = process.argv[2] ?? "public/book.pdf";
const pdfPath = resolve(root, input);
const outputPath = resolve(root, "public/persona-vector-index.json");

function makeChunks(pdfText) {
  const pages = pdfText.split("\f");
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

const pdfText = execFileSync("pdftotext", ["-layout", pdfPath, "-"], {
  encoding: "utf8",
  maxBuffer: 20 * 1024 * 1024,
});
const chunks = makeChunks(pdfText);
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
    vocabulary,
    idf,
    documents,
  })}\n`,
);

console.log(`Saved ${documents.length} searchable chunks (${vocabulary.length} terms) to ${outputPath}`);
