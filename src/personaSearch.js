let indexPromise;

const STOP_WORDS = new Set(
  "a an and are as at be been but by can did do does for from had has have he her his how i if in into is it its may not of on or our she so than that the their them then there these they this to was were what when where which who will with would you your".split(
    " ",
  ),
);

export function tokenize(text) {
  const words = text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  const terms = [];

  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    if (!STOP_WORDS.has(word) && word.length >= 3) terms.push(word);

    const next = words[index + 1];
    if (next && !STOP_WORDS.has(word) && !STOP_WORDS.has(next)) {
      terms.push(`${word}_${next}`);
    }
  }
  return terms;
}

export function loadPersonaIndex(indexPath) {
  if (!indexPath) return Promise.reject(new Error("Set sourceIndex in src/persona.js."));
  if (!indexPromise) {
    indexPromise = fetch(indexPath)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Book index failed to load (${response.status}).`);
        }
        return response.json();
      })
      .then((index) => {
        if (
          index?.version !== 1 ||
          !Array.isArray(index.vocabulary) ||
          !Array.isArray(index.idf) ||
          !Array.isArray(index.documents)
        ) {
          throw new Error("The book index has an invalid format.");
        }
        return index;
      })
      .catch((error) => {
        indexPromise = undefined;
        throw error;
      });
  }
  return indexPromise;
}

export function getRelevantSourceContext(question, index, bookTitle, maxChars = 16000) {
  const terms = tokenize(question);
  if (!terms.length) return "";

  const vocabularyIndex = new Map(index.vocabulary.map((term, position) => [term, position]));
  const queryFrequency = new Map();
  for (const term of terms) {
    const position = vocabularyIndex.get(term);
    if (position !== undefined) {
      queryFrequency.set(position, (queryFrequency.get(position) ?? 0) + 1);
    }
  }
  if (!queryFrequency.size) return "";

  const query = new Map();
  let queryNorm = 0;
  for (const [position, count] of queryFrequency) {
    const weight = (1 + Math.log(count)) * index.idf[position];
    query.set(position, weight);
    queryNorm += weight * weight;
  }
  queryNorm = Math.sqrt(queryNorm) || 1;
  for (const [position, weight] of query) {
    query.set(position, weight / queryNorm);
  }

  const matches = index.documents
    .map((document) => {
      let score = 0;
      for (const [position, weight] of document.vector) {
        score += (query.get(position) ?? 0) * weight;
      }
      return { ...document, score };
    })
    .filter((document) => document.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 8);

  let context = `Relevant passages from ${bookTitle} (PDF page numbers):\n\n`;
  for (const match of matches) {
    const excerpt = `[[PDF page ${match.page}]]\n${match.text}\n\n`;
    if (context.length + excerpt.length > maxChars) {
      const remaining = maxChars - context.length;
      if (remaining > 100) context += `${excerpt.slice(0, remaining)}\n`;
      break;
    }
    context += excerpt;
  }
  return matches.length ? context : "";
}
