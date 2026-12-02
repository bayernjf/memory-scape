import type { MemoryEntry, ProjectState, SceneObject } from "../editor/types";

export interface InterviewObjectRef {
  id: string;
  name: string;
  kind: SceneObject["kind"];
}

export interface InterviewMemoryRef {
  id: string;
  objectId: string;
  title: string;
  body: string;
  year: number | null;
}

export interface InterviewContext {
  sceneTitle: string;
  focusObject: InterviewObjectRef;
  objects: InterviewObjectRef[];
  /**
   * Only confirmed memories enter the interview context. Drafts are the user's
   * notes, not facts the interviewer may quote back as established history.
   */
  confirmedMemories: InterviewMemoryRef[];
}

export interface InterviewQuestion {
  question: string;
  targetObjectId: string;
  intent:
    | "opening"
    | "clarify_detail"
    | "clarify_people"
    | "clarify_time"
    | "clarify_change"
    | "summarize"
    | "next_object"
    | "wrap_up";
  followUp?: string;
  evidenceObjectIds: string[];
}

export interface InterviewDraft {
  title: string;
  body: string;
  year: number | null;
  timeLabel: string | null;
  sourceQuote: string;
  confidence: number;
}

export interface QuestionInput {
  context: InterviewContext;
  turn: number;
  previousQuestions: string[];
}

export interface ExtractInput {
  context: InterviewContext;
  question: InterviewQuestion;
  answer: string;
}

export interface InterviewProvider {
  id: string;
  label: string;
  question(input: QuestionInput): InterviewQuestion | Promise<InterviewQuestion>;
  extract(input: ExtractInput): InterviewDraft[] | Promise<InterviewDraft[]>;
}

export class InterviewContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InterviewContextError";
  }
}

function toObjectRef(object: SceneObject): InterviewObjectRef {
  return { id: object.id, name: object.name, kind: object.kind };
}

function toMemoryRef(memory: MemoryEntry): InterviewMemoryRef {
  return {
    id: memory.id,
    objectId: memory.objectId,
    title: memory.title,
    body: memory.body,
    year: memory.year,
  };
}

export function buildInterviewContext(
  state: ProjectState,
  focusObjectId: string,
): InterviewContext {
  const focusObject = state.objects.find((object) => object.id === focusObjectId);
  if (!focusObject) {
    throw new InterviewContextError(`物件 ${focusObjectId} 不存在，无法发起访谈`);
  }
  return {
    sceneTitle: state.sceneTitle,
    focusObject: toObjectRef(focusObject),
    objects: state.objects.map(toObjectRef),
    confirmedMemories: state.memories
      .filter((memory) => memory.status === "confirmed")
      .map(toMemoryRef),
  };
}
