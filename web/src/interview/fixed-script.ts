import type {
  ExtractInput,
  InterviewDraft,
  InterviewQuestion,
  QuestionInput,
} from "./types";

const INTENTS: InterviewQuestion["intent"][] = [
  "opening",
  "clarify_detail",
  "clarify_people",
  "clarify_time",
  "clarify_change",
  "summarize",
  "next_object",
];

function focusMemoryTitle(context: QuestionInput["context"]): string | null {
  return (
    context.confirmedMemories
      .filter((memory) => memory.objectId === context.focusObject.id)
      .at(-1)?.title ?? null
  );
}

function templates(context: QuestionInput["context"]): string[] {
  const name = context.focusObject.name;
  const known = focusMemoryTitle(context);
  return [
    `关于「${name}」，你最先想起的是什么？它平时放在哪里、用来做什么？`,
    known === null
      ? `再走近一点看「${name}」，有没有一个具体的声音、气味或触感先冒出来？`
      : `你之前记下「${known}」。围着「${name}」，还有哪个细节是你不想忘记的？`,
    `那时候，谁最常出现在「${name}」旁边？你们一起做过什么？`,
    `如果给这段记忆补一个年份或季节，你会说是哪一年、什么季节？不用精确到日。`,
    `「${name}」现在还在原来的位置吗？后来它去了哪里？`,
    `如果只能用一句话把「${name}」留给以后的人，你会怎么说？`,
    `谢谢。还有哪个物件或角落，一看到就会把你带回这里？`,
  ];
}

export function fixedScriptQuestion(input: QuestionInput): InterviewQuestion {
  const questions = templates(input.context);
  const index = Math.min(Math.max(0, input.turn), questions.length - 1);
  const question = questions[index] ?? questions[0] ?? "";
  const intent = INTENTS[index] ?? "wrap_up";
  return {
    question,
    targetObjectId: input.context.focusObject.id,
    intent,
    evidenceObjectIds: [input.context.focusObject.id],
  };
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[。！？!?；;\n])/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

function pickQuote(answer: string): string {
  const sentences = splitSentences(answer);
  const firstSubstantive = sentences.find((sentence) => sentence.length >= 6);
  return firstSubstantive ?? sentences[0] ?? answer.trim();
}

function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max).join("")}…`;
}

function pickYear(answer: string): { year: number | null; timeLabel: string | null } {
  const match = answer.match(/((?:18|19|20)\d{2})\s*年?/);
  if (!match?.[1]) return { year: null, timeLabel: null };
  const year = Number.parseInt(match[1], 10);
  if (!Number.isFinite(year) || year < 1800 || year > 2100) {
    return { year: null, timeLabel: null };
  }
  const season = answer.match(/(春|夏|秋|冬)(天|季)?/);
  return {
    year,
    timeLabel: season?.[0] ? `${year} 年${season[0]}` : `${year} 年`,
  };
}

function confidenceFor(quote: string, answer: string): number {
  const uncertain = /(可能|好像|也许|记不清|不确定|大概)/.test(answer);
  if (uncertain) return 0.52;
  if (quote.length >= 14) return 0.88;
  if (quote.length >= 8) return 0.8;
  return 0.64;
}

function draftTitle(quote: string): string {
  const cleaned = quote
    .replace(/[，。！？、；：""''（）()\[\]【】]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length === 0) return "未命名记忆";
  const firstClause = cleaned.split(/\s+/)[0] ?? cleaned;
  return clip(firstClause.length >= 4 ? firstClause : cleaned, 20);
}

export function fixedScriptExtract(input: ExtractInput): InterviewDraft[] {
  const answer = input.answer.trim();
  if (answer.length === 0) return [];
  const sourceQuote = pickQuote(answer);
  const { year, timeLabel } = pickYear(answer);
  return [
    {
      title: draftTitle(sourceQuote),
      body: answer,
      year,
      timeLabel,
      sourceQuote,
      confidence: confidenceFor(sourceQuote, answer),
    },
  ];
}
