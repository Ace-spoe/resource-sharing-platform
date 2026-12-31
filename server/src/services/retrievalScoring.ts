export interface HighlightSegment {
  text: string;
  match: boolean;
}

export interface ScoringCandidate {
  id: string;
  resourceId: string;
  courseId: string;
  title: string;
  pageNo: number;
  text: string;
  verificationStatus: string;
  vectorScore?: number;
  tsvScore?: number;
}

export type ScoredResult<T extends ScoringCandidate = ScoringCandidate> = T & {
  score: number;
  lexicalScore: number;
};

export interface FuseOptions {
  topK?: number;
  minScore?: number;
}

export interface ChunkOptions {
  maxChars?: number;
  overlapChars?: number;
}

const STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "if",
  "then",
  "else",
  "when",
  "where",
  "why",
  "how",
  "what",
  "which",
  "who",
  "whom",
  "whose",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "am",
  "do",
  "does",
  "did",
  "have",
  "has",
  "had",
  "will",
  "would",
  "shall",
  "should",
  "can",
  "could",
  "may",
  "might",
  "must",
  "of",
  "in",
  "to",
  "for",
  "with",
  "on",
  "at",
  "from",
  "by",
  "about",
  "as",
  "into",
  "like",
  "through",
  "after",
  "over",
  "between",
  "out",
  "against",
  "during",
  "without",
  "before",
  "under",
  "around",
  "among",
  "above",
  "below",
  "up",
  "down",
  "off",
  "no",
  "nor",
  "not",
  "only",
  "own",
  "same",
  "so",
  "than",
  "too",
  "very",
  "just",
  "that",
  "this",
  "these",
  "those",
  "it",
  "its",
  "they",
  "them",
  "their",
  "we",
  "our",
  "you",
  "your",
  "he",
  "she",
  "him",
  "her",
  "his",
  "all",
  "any",
  "both",
  "each",
  "few",
  "more",
  "most",
  "other",
  "some",
  "such",
  "also",
  "there",
  "here",
  "because",
  "while",
  "explain",
  "describe",
  "compare",
  "difference",
  "differences",
  "work",
  "works",
  "used",
  "using",
]);

const DEFAULT_TOP_K = 10;
const DEFAULT_MIN_SCORE = 0;
const RRF_K = 60;
const TITLE_BOOST = 1.5;
const BM25_K1 = 1.2;
const BM25_B = 0.75;
const AVG_DOC_LENGTH = 120;
const AVG_TITLE_LENGTH = 8;

function collapseDoubleConsonant(word: string): string {
  if (word.length < 3) {
    return word;
  }
  const last = word[word.length - 1];
  const prev = word[word.length - 2];
  if (
    last === prev &&
    "bcdfghjklmnpqrstvwxz".includes(last) &&
    last !== "l" &&
    last !== "s" &&
    last !== "z"
  ) {
    return word.slice(0, -1);
  }
  return word;
}

function stemToken(raw: string): string {
  let token = raw;
  if (token.length <= 3) {
    return token;
  }

  // Plural / verb suffix handling
  if (token.endsWith("ies") && token.length > 4) {
    token = `${token.slice(0, -3)}y`;
  } else if (token.endsWith("sses") && token.length > 5) {
    token = token.slice(0, -2);
  } else if (
    /(ches|shes|xes|zes)$/.test(token) &&
    token.length > 5
  ) {
    token = token.slice(0, -2);
  } else if (
    token.endsWith("s") &&
    !token.endsWith("ss") &&
    !token.endsWith("us") &&
    !token.endsWith("is")
  ) {
    token = token.slice(0, -1);
  }

  // -ing and -ed light suffix stripping
  if (token.endsWith("ing") && token.length > 5) {
    token = collapseDoubleConsonant(token.slice(0, -3));
  } else if (token.endsWith("ed") && token.length > 4) {
    token = collapseDoubleConsonant(token.slice(0, -2));
  }

  // Normalize trailing silent 'e' so forms like "page"/"paging" and "rotate"/"rotating" align.
  if (
    token.length > 3 &&
    token.endsWith("e") &&
    !token.endsWith("ee") &&
    !token.endsWith("ie") &&
    !token.endsWith("ye")
  ) {
    token = token.slice(0, -1);
  }

  return token;
}

function normalizePhrase(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function tokenize(text: string): string[] {
  if (!text) {
    return [];
  }

  const rawTokens = text
    .toLowerCase()
    .split(/[^a-z0-9]+/g)
    .filter((t) => t.length >= 2);

  const tokens: string[] = [];
  for (const raw of rawTokens) {
    if (STOPWORDS.has(raw)) {
      continue;
    }
    const stemmed = stemToken(raw);
    if (stemmed.length >= 2 && !STOPWORDS.has(stemmed)) {
      tokens.push(stemmed);
    }
  }

  return tokens;
}

function buildTermFrequencies(tokens: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return counts;
}

function bm25TermScore(tf: number, docLength: number, avgLength: number): number {
  if (tf <= 0) {
    return 0;
  }
  const lengthNorm = 1 - BM25_B + BM25_B * (docLength / avgLength);
  return (tf * (BM25_K1 + 1)) / (tf + BM25_K1 * lengthNorm);
}

export function computeLexicalScore(
  query: string,
  text: string,
  title = ""
): number {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) {
    return 0;
  }

  const bodyTokens = tokenize(text);
  const titleTokens = tokenize(title);
  if (bodyTokens.length === 0 && titleTokens.length === 0) {
    return 0;
  }

  const bodyFreq = buildTermFrequencies(bodyTokens);
  const titleFreq = buildTermFrequencies(titleTokens);
  const uniqueQueryTokens = Array.from(new Set(queryTokens));

  let termScore = 0;
  let matchedCount = 0;

  for (const term of uniqueQueryTokens) {
    const bodyTf = bodyFreq.get(term) ?? 0;
    const titleTf = titleFreq.get(term) ?? 0;
    if (bodyTf === 0 && titleTf === 0) {
      continue;
    }
    matchedCount += 1;
    const bodyContribution = bm25TermScore(
      bodyTf,
      bodyTokens.length,
      AVG_DOC_LENGTH
    );
    const titleContribution =
      bm25TermScore(titleTf, titleTokens.length, AVG_TITLE_LENGTH) *
      TITLE_BOOST;
    termScore += bodyContribution + titleContribution;
  }

  if (matchedCount === 0) {
    return 0;
  }

  // Reward queries where a higher fraction of query terms are covered.
  const coverage = matchedCount / uniqueQueryTokens.length;
  let score = termScore * (0.3 + 0.7 * coverage);

  // Exact-phrase bonus on normalized text and title.
  const normalizedQuery = normalizePhrase(query);
  const normalizedBody = normalizePhrase(text);
  const normalizedTitle = normalizePhrase(title);

  if (normalizedQuery.length >= 4 && normalizedQuery.includes(" ")) {
    if (normalizedBody.includes(normalizedQuery)) {
      score += 2.5;
    }
    if (normalizedTitle.includes(normalizedQuery)) {
      score += 2.5 * TITLE_BOOST;
    }
  }

  // Adjacent stemmed-bigram bonus for natural-language queries whose full wording isn't verbatim.
  if (queryTokens.length >= 2) {
    const bodyBigrams = new Set<string>();
    for (let i = 0; i < bodyTokens.length - 1; i += 1) {
      bodyBigrams.add(`${bodyTokens[i]} ${bodyTokens[i + 1]}`);
    }
    const titleBigrams = new Set<string>();
    for (let i = 0; i < titleTokens.length - 1; i += 1) {
      titleBigrams.add(`${titleTokens[i]} ${titleTokens[i + 1]}`);
    }

    let bigramBonus = 0;
    const seenBigrams = new Set<string>();
    for (let i = 0; i < queryTokens.length - 1; i += 1) {
      const bigram = `${queryTokens[i]} ${queryTokens[i + 1]}`;
      if (seenBigrams.has(bigram)) {
        continue;
      }
      seenBigrams.add(bigram);
      if (bodyBigrams.has(bigram)) {
        bigramBonus += 0.85;
      }
      if (titleBigrams.has(bigram)) {
        bigramBonus += 0.85 * TITLE_BOOST;
      }
    }
    score += bigramBonus;
  }

  return Number(score.toFixed(6));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i += 1) {
    const ai = a[i];
    const bi = b[i];
    if (!Number.isFinite(ai) || !Number.isFinite(bi)) {
      return 0;
    }
    dot += ai * bi;
    normA += ai * ai;
    normB += bi * bi;
  }

  if (normA === 0 || normB === 0) {
    return 0;
  }

  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function buildRankMap(
  entries: Array<{ index: number; value: number }>
): Map<number, number> {
  const positive = entries
    .filter((entry) => entry.value > 0)
    .sort((a, b) => b.value - a.value);

  const ranks = new Map<number, number>();
  for (let i = 0; i < positive.length; i += 1) {
    ranks.set(positive[i].index, i + 1);
  }
  return ranks;
}

function rrfContribution(rank: number | undefined): number {
  if (rank === undefined) {
    return 0;
  }
  return (RRF_K + 1) / (RRF_K + rank);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

export function fuseHybridScores<T extends ScoringCandidate>(
  candidates: T[],
  query: string,
  options: FuseOptions = {}
): ScoredResult<T>[] {
  const topK = options.topK ?? DEFAULT_TOP_K;
  const minScore = options.minScore ?? DEFAULT_MIN_SCORE;

  if (topK <= 0 || candidates.length === 0) {
    return [];
  }

  // Strictly exclude taken_down resources before scoring or ranking.
  const eligible = candidates.filter(
    (candidate) => candidate.verificationStatus !== "taken_down"
  );
  if (eligible.length === 0) {
    return [];
  }

  const lexicalScores = eligible.map((candidate) =>
    computeLexicalScore(query, candidate.text, candidate.title)
  );
  const vectorScores = eligible.map((candidate) =>
    Number.isFinite(candidate.vectorScore) && (candidate.vectorScore ?? 0) > 0
      ? (candidate.vectorScore as number)
      : 0
  );
  const tsvScores = eligible.map((candidate) =>
    Number.isFinite(candidate.tsvScore) && (candidate.tsvScore ?? 0) > 0
      ? (candidate.tsvScore as number)
      : 0
  );

  const hasLexical = lexicalScores.some((s) => s > 0);
  const hasVector = vectorScores.some((s) => s > 0);
  const hasTsv = tsvScores.some((s) => s > 0);

  if (!hasLexical && !hasVector && !hasTsv) {
    return [];
  }

  const lexicalRanks = buildRankMap(
    lexicalScores.map((value, index) => ({ index, value }))
  );
  const vectorRanks = buildRankMap(
    vectorScores.map((value, index) => ({ index, value }))
  );
  const tsvRanks = buildRankMap(
    tsvScores.map((value, index) => ({ index, value }))
  );

  // Active channel weights renormalized across whichever signals exist.
  const rawLexWeight = hasLexical ? 0.45 : 0;
  const rawVecWeight = hasVector ? 0.35 : 0;
  const rawTsvWeight = hasTsv ? 0.2 : 0;
  const weightSum = rawLexWeight + rawVecWeight + rawTsvWeight;

  const lexWeight = rawLexWeight / weightSum;
  const vecWeight = rawVecWeight / weightSum;
  const tsvWeight = rawTsvWeight / weightSum;

  const queryTokens = [...new Set(tokenize(query))];

  const scored: ScoredResult<T>[] = eligible.map((candidate, index) => {
    const lex = lexicalScores[index];
    const vec = vectorScores[index];
    const tsv = tsvScores[index];

    if (lex <= 0 && vec <= 0 && tsv <= 0) {
      return { ...candidate, score: 0, lexicalScore: 0 };
    }

    // Apply query-term coverage damping to tsvScore as well so a single stray
    // matching word in Postgres ts_rank_cd cannot push unrelated queries over
    // the refusal threshold.
    let tsvCoverageFactor = 1;
    if (tsv > 0 && queryTokens.length > 0) {
      const docTokenSet = new Set(
        tokenize(`${candidate.title ?? ""} ${candidate.text}`)
      );
      let matchedTerms = 0;
      for (const token of queryTokens) {
        if (docTokenSet.has(token)) matchedTerms += 1;
      }
      const coverage = matchedTerms / queryTokens.length;
      tsvCoverageFactor = 0.25 + 0.75 * coverage;
    }

    // Soft absolute saturation keeps out-of-scope weak matches low even without other strong hits.
    const lexAbs = lex > 0 ? lex / (lex + 2.0) : 0;
    const vecAbs = vec > 0 ? clamp01(vec) : 0;
    const tsvAbs = tsv > 0 ? (tsv / (tsv + 0.5)) * tsvCoverageFactor : 0;

    const lexBlend =
      lex > 0
        ? lexAbs * (0.7 + 0.3 * rrfContribution(lexicalRanks.get(index)))
        : 0;
    const vecBlend =
      vec > 0
        ? vecAbs * (0.7 + 0.3 * rrfContribution(vectorRanks.get(index)))
        : 0;
    const tsvBlend =
      tsv > 0
        ? tsvAbs * (0.7 + 0.3 * rrfContribution(tsvRanks.get(index)))
        : 0;

    const fused =
      lexWeight * lexBlend + vecWeight * vecBlend + tsvWeight * tsvBlend;

    return {
      ...candidate,
      score: Number(fused.toFixed(6)),
      lexicalScore: lex,
    };
  });

  return scored
    .filter((item) => item.score > 0 && item.score >= minScore)
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      if (b.lexicalScore !== a.lexicalScore) {
        return b.lexicalScore - a.lexicalScore;
      }
      return a.pageNo - b.pageNo;
    })
    .slice(0, topK);
}

interface WordSpan {
  start: number;
  end: number;
  matched: boolean;
}

function findMatchedWordSpans(text: string, query: string): WordSpan[] {
  const queryStems = new Set(tokenize(query));
  if (queryStems.size === 0 || !text) {
    return [];
  }

  const spans: WordSpan[] = [];
  const wordRegex = /[A-Za-z0-9]+/g;
  let match: RegExpExecArray | null = wordRegex.exec(text);

  while (match !== null) {
    const raw = match[0].toLowerCase();
    const stem = raw.length >= 2 && !STOPWORDS.has(raw) ? stemToken(raw) : "";
    if (stem && queryStems.has(stem)) {
      spans.push({
        start: match.index,
        end: match.index + match[0].length,
        matched: true,
      });
    }
    match = wordRegex.exec(text);
  }

  return spans;
}

function pickBestWindow(
  text: string,
  spans: WordSpan[],
  maxLength: number
): { start: number; end: number } {
  if (text.length <= maxLength) {
    return { start: 0, end: text.length };
  }

  if (spans.length === 0) {
    let end = maxLength;
    while (end > 0 && end < text.length && !/\s/.test(text[end])) {
      end -= 1;
    }
    return { start: 0, end: end > 0 ? end : maxLength };
  }

  let bestCenter = spans[0].start;
  let bestSpanCount = -1;

  for (let i = 0; i < spans.length; i += 1) {
    const winStart = spans[i].start;
    const winEnd = winStart + maxLength;
    let count = 0;
    for (let j = i; j < spans.length && spans[j].start < winEnd; j += 1) {
      count += 1;
    }
    if (count > bestSpanCount) {
      bestSpanCount = count;
      bestCenter = Math.floor((spans[i].start + spans[i].end) / 2);
    }
  }

  let start = Math.max(0, bestCenter - Math.floor(maxLength / 3));
  let end = Math.min(text.length, start + maxLength);
  if (end - start < maxLength) {
    start = Math.max(0, end - maxLength);
  }

  // Snap window boundaries to whitespace to avoid splitting words mid-character.
  if (start > 0) {
    const nextSpace = text.indexOf(" ", start);
    if (nextSpace !== -1 && nextSpace < end && nextSpace - start <= 20) {
      start = nextSpace + 1;
    }
  }
  if (end < text.length) {
    const prevSpace = text.lastIndexOf(" ", end);
    if (prevSpace > start && end - prevSpace <= 20) {
      end = prevSpace;
    }
  }

  return { start, end };
}

export function buildSafeHighlights(
  text: string,
  query: string,
  maxLength = 220
): { snippet: string; highlights: HighlightSegment[] } {
  const normalizedText = text.replace(/\s+/g, " ").trim();
  if (!normalizedText) {
    return { snippet: "", highlights: [] };
  }

  const safeMaxLength = Math.max(40, Math.floor(maxLength));
  const spans = findMatchedWordSpans(normalizedText, query);
  const { start, end } = pickBestWindow(normalizedText, spans, safeMaxLength);

  const prefix = start > 0 ? "…" : "";
  const suffix = end < normalizedText.length ? "…" : "";
  const core = normalizedText.slice(start, end);
  const snippet = `${prefix}${core}${suffix}`;

  const highlights: HighlightSegment[] = [];
  const pushSegment = (segmentText: string, matched: boolean): void => {
    if (!segmentText) {
      return;
    }
    const prev = highlights[highlights.length - 1];
    if (prev && prev.match === matched) {
      prev.text += segmentText;
    } else {
      highlights.push({ text: segmentText, match: matched });
    }
  };

  if (prefix) {
    pushSegment(prefix, false);
  }

  let cursor = start;
  for (const span of spans) {
    if (span.end <= start || span.start >= end) {
      continue;
    }
    const clampedStart = Math.max(start, span.start);
    const clampedEnd = Math.min(end, span.end);
    if (clampedStart > cursor) {
      pushSegment(normalizedText.slice(cursor, clampedStart), false);
    }
    pushSegment(normalizedText.slice(clampedStart, clampedEnd), true);
    cursor = clampedEnd;
  }

  if (cursor < end) {
    pushSegment(normalizedText.slice(cursor, end), false);
  }

  if (suffix) {
    pushSegment(suffix, false);
  }

  return { snippet, highlights };
}

function splitOversizedSegment(segment: string, maxChars: number): string[] {
  const sentences = segment
    .split(/(?<=[.!?])\s+/g)
    .map((s) => s.trim())
    .filter(Boolean);

  const parts: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= maxChars) {
      parts.push(sentence);
      continue;
    }

    // Fall back to word-level slicing for extremely long sentences.
    const words = sentence.split(/\s+/g);
    let current = "";
    for (const word of words) {
      if (!current) {
        if (word.length <= maxChars) {
          current = word;
        } else {
          for (let i = 0; i < word.length; i += maxChars) {
            parts.push(word.slice(i, i + maxChars));
          }
        }
        continue;
      }

      if (current.length + 1 + word.length <= maxChars) {
        current = `${current} ${word}`;
      } else {
        parts.push(current);
        if (word.length <= maxChars) {
          current = word;
        } else {
          for (let i = 0; i < word.length; i += maxChars) {
            parts.push(word.slice(i, i + maxChars));
          }
          current = "";
        }
      }
    }
    if (current) {
      parts.push(current);
    }
  }

  return parts;
}

function buildOverlapTail(chunk: string, overlapChars: number): string {
  if (overlapChars <= 0 || chunk.length <= overlapChars) {
    return chunk;
  }

  const rawStart = chunk.length - overlapChars;
  const nextSpace = chunk.indexOf(" ", rawStart);
  if (nextSpace !== -1 && nextSpace < chunk.length - 1) {
    return chunk.slice(nextSpace + 1).trim();
  }
  return chunk.slice(rawStart).trim();
}

export function chunkPageText(
  text: string,
  options: ChunkOptions = {}
): string[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return [];
  }

  const maxChars = Math.max(100, Math.floor(options.maxChars ?? 900));
  const rawOverlap = Math.max(0, Math.floor(options.overlapChars ?? 150));
  const overlapChars = Math.min(rawOverlap, Math.floor(maxChars / 2));

  if (normalized.length <= maxChars) {
    return [normalized];
  }

  const paragraphs = normalized
    .split(/\n{2,}/g)
    .map((p) => p.trim())
    .filter(Boolean);

  const units: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= maxChars) {
      units.push(paragraph);
    } else {
      units.push(...splitOversizedSegment(paragraph, maxChars));
    }
  }

  const chunks: string[] = [];
  let current = "";

  for (const unit of units) {
    if (!current) {
      current = unit;
      continue;
    }

    const separator = current.length + 2 + unit.length <= maxChars ? "\n\n" : " ";
    if (current.length + separator.length + unit.length <= maxChars) {
      current = `${current}${separator}${unit}`;
      continue;
    }

    chunks.push(current);

    const overlap = buildOverlapTail(current, overlapChars);
    if (overlap && overlap.length + 1 + unit.length <= maxChars) {
      current = `${overlap} ${unit}`;
    } else {
      current = unit;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}
