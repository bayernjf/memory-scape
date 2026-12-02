import { describe, expect, it } from "vitest";
import { addMemory, addObject, createProject, updateMemory } from "../editor/project";
import { fixedScriptExtract, fixedScriptQuestion } from "./fixed-script";
import { buildInterviewContext } from "./types";
import {
  InterviewValidationError,
  fixedScriptProvider,
  isDraftConfidence,
  requestDrafts,
  validateInterviewDrafts,
} from "./validation";

const NOW = "2026-12-02T00:00:00.000Z";

function fixture() {
  let state = createProject({ sceneId: "scene-1", sceneTitle: "老屋" }, NOW, "project-1");
  const first = addObject(state, { kind: "box", name: "灶台" }, NOW, "object-1");
  state = first.state;
  const confirmed = addMemory(
    state,
    { objectId: first.object.id, title: "铝锅烧水", body: "冬天用铝锅烧水。", year: 1998 },
    NOW,
    "memory-1",
  );
  state = updateMemory(confirmed.state, "memory-1", { status: "confirmed" }, NOW);
  const draft = addMemory(
    state,
    { objectId: first.object.id, title: "未确认的猜想", body: "好像是邻居家的。" },
    NOW,
    "memory-2",
  );
  return { state: draft.state, objectId: first.object.id };
}

describe("interview context", () => {
  it("includes only confirmed memories", () => {
    const { state, objectId } = fixture();
    const context = buildInterviewContext(state, objectId);
    expect(context.focusObject.name).toBe("灶台");
    expect(context.confirmedMemories).toHaveLength(1);
    expect(context.confirmedMemories[0]?.title).toBe("铝锅烧水");
    expect(context.confirmedMemories.some((memory) => memory.title === "未确认的猜想")).toBe(false);
  });

  it("rejects a missing focus object", () => {
    const { state } = fixture();
    expect(() => buildInterviewContext(state, "missing")).toThrow("不存在");
  });
});

describe("fixed script interview", () => {
  it("asks an object-specific opening question", () => {
    const { state, objectId } = fixture();
    const context = buildInterviewContext(state, objectId);
    const question = fixedScriptQuestion({ context, turn: 0, previousQuestions: [] });
    expect(question.question).toContain("灶台");
    expect(question.targetObjectId).toBe(objectId);
    expect(question.intent).toBe("opening");
  });

  it("references a confirmed memory in the second turn", () => {
    const { state, objectId } = fixture();
    const context = buildInterviewContext(state, objectId);
    const question = fixedScriptQuestion({ context, turn: 1, previousQuestions: [] });
    expect(question.question).toContain("铝锅烧水");
  });

  it("extracts a quote that is present in the answer", () => {
    const { state, objectId } = fixture();
    const context = buildInterviewContext(state, objectId);
    const question = fixedScriptQuestion({ context, turn: 0, previousQuestions: [] });
    const answer = "冬天就用那个铝锅烧水，旁边放把蒲扇，1998 年冬天特别冷。";
    const drafts = fixedScriptExtract({ context, question, answer });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.sourceQuote).toBe("冬天就用那个铝锅烧水，旁边放把蒲扇，1998 年冬天特别冷。");
    expect(answer.includes(drafts[0]?.sourceQuote ?? "")).toBe(true);
    expect(drafts[0]?.year).toBe(1998);
    expect(drafts[0]?.confidence).toBeGreaterThan(0.6);
  });
});

describe("interview validation", () => {
  const answer = "冬天就用那个铝锅烧水，旁边放把蒲扇。";

  it("accepts exact quotes and rejects fabricated quotes", () => {
    const valid = validateInterviewDrafts(
      [
        {
          title: "铝锅烧水",
          body: answer,
          year: 1998,
          timeLabel: "1998 年冬天",
          sourceQuote: "冬天就用那个铝锅烧水",
          confidence: 0.86,
        },
      ],
      answer,
    );
    expect(valid[0]?.sourceQuote).toBe("冬天就用那个铝锅烧水");

    expect(() =>
      validateInterviewDrafts(
        [
          {
            title: "铝锅烧水",
            body: answer,
            year: 1998,
            timeLabel: null,
            sourceQuote: "夏天用铁锅做饭",
            confidence: 0.86,
          },
        ],
        answer,
      ),
    ).toThrow(InterviewValidationError);
  });

  it("marks low-confidence drafts", () => {
    expect(isDraftConfidence(0.59)).toBe(true);
    expect(isDraftConfidence(0.6)).toBe(false);
  });

  it("falls back to the fixed script when a provider emits a bad quote", async () => {
    const { state, objectId } = fixture();
    const context = buildInterviewContext(state, objectId);
    const question = fixedScriptQuestion({ context, turn: 0, previousQuestions: [] });
    const result = await requestDrafts(
      {
        id: "test-bad",
        label: "bad",
        question: () => question,
        extract: () => [
          {
            title: "伪造",
            body: answer,
            year: null,
            timeLabel: null,
            sourceQuote: "这句话不在回答里",
            confidence: 0.9,
          },
        ],
      },
      { context, question, answer },
    );
    expect(result.fallbackUsed).toBe(true);
    expect(result.drafts[0]?.sourceQuote).toBe(answer);
  });

  it("keeps the fixed provider path validated", async () => {
    const { state, objectId } = fixture();
    const context = buildInterviewContext(state, objectId);
    const question = fixedScriptQuestion({ context, turn: 0, previousQuestions: [] });
    const result = await requestDrafts(fixedScriptProvider, { context, question, answer });
    expect(result.fallbackUsed).toBe(false);
    expect(result.drafts[0]?.sourceQuote).toBe(answer);
  });
});
