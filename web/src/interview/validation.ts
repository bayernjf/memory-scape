import type { ExtractInput, InterviewDraft, InterviewProvider, QuestionInput } from "./types";
import { fixedScriptExtract, fixedScriptQuestion } from "./fixed-script";

export class InterviewValidationError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(issues.length === 0 ? message : `${message}: ${issues.join("; ")}`);
    this.name = "InterviewValidationError";
    this.issues = issues;
  }
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new InterviewValidationError(`${path} 必须是对象`);
  }
  return value as Record<string, unknown>;
}

function asText(value: unknown, path: string, max: number): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new InterviewValidationError(`${path} 必须是非空字符串`);
  }
  const text = value.trim();
  if (text.length > max) throw new InterviewValidationError(`${path} 超过 ${max} 字`);
  return text;
}

function asConfidence(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new InterviewValidationError("confidence 必须在 0～1 之间");
  }
  return value;
}

function asYear(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1800 || value > 2100) {
    throw new InterviewValidationError("year 必须是 1800～2100 的整数或 null");
  }
  return value;
}

/**
 * Model (or fixed-script) output is untrusted. Every source quote must be an
 * exact substring of the user's answer; a fabricated citation rejects the
 * whole batch, so no unsourced fact can enter the memory list.
 */
export function validateInterviewDrafts(
  raw: unknown,
  answer: string,
  options: { maxEntries?: number } = {},
): InterviewDraft[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new InterviewValidationError("抽取结果为空");
  }
  const maxEntries = options.maxEntries ?? 3;
  if (raw.length > maxEntries) {
    throw new InterviewValidationError(`单轮最多 ${maxEntries} 条抽取结果`);
  }
  const normalizedAnswer = answer.trim();
  if (normalizedAnswer.length === 0) {
    throw new InterviewValidationError("回答为空，无法校验来源");
  }

  return raw.map((value, index) => {
    const path = `entries[${index}]`;
    const record = asRecord(value, path);
    const sourceQuote = asText(record.sourceQuote, `${path}.sourceQuote`, 400);
    if (!normalizedAnswer.includes(sourceQuote)) {
      throw new InterviewValidationError(`${path}.sourceQuote 不是用户回答的原文片段`, [
        sourceQuote,
      ]);
    }
    return {
      title: asText(record.title, `${path}.title`, 60),
      body: asText(record.body, `${path}.body`, 2000),
      year: asYear(record.year),
      timeLabel:
        typeof record.timeLabel === "string" && record.timeLabel.trim().length > 0
          ? record.timeLabel.trim()
          : null,
      sourceQuote,
      confidence: asConfidence(record.confidence),
    };
  });
}

export function isDraftConfidence(confidence: number): boolean {
  return confidence < 0.6;
}

export const fixedScriptProvider: InterviewProvider = {
  id: "fixed-script",
  label: "固定脚本 · 本地",
  question: (input: QuestionInput) => fixedScriptQuestion(input),
  extract: (input: ExtractInput) => fixedScriptExtract(input),
};

/**
 * Provider output is validated before the UI can show it. A failing provider
 * falls back to the deterministic script, so a malformed model response cannot
 * block the interview.
 */
export async function requestDrafts(
  provider: InterviewProvider,
  input: ExtractInput,
): Promise<{ drafts: InterviewDraft[]; fallbackUsed: boolean }> {
  try {
    const raw = await provider.extract(input);
    return { drafts: validateInterviewDrafts(raw, input.answer), fallbackUsed: false };
  } catch (error) {
    if (provider.id === fixedScriptProvider.id) throw error;
    const raw = await fixedScriptProvider.extract(input);
    return { drafts: validateInterviewDrafts(raw, input.answer), fallbackUsed: true };
  }
}
