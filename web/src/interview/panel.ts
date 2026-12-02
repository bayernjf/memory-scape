import type { SceneEditor } from "../editor/editor";
import type { MemoryEntry } from "../editor/types";
import {
  buildInterviewContext,
  type InterviewContext,
  type InterviewDraft,
  type InterviewQuestion,
} from "./types";
import { fixedScriptProvider, isDraftConfidence, requestDrafts } from "./validation";

export interface InterviewPanelHooks {
  onToast?: (message: string) => void;
  onError?: (error: Error) => void;
}

export interface InterviewPanelState {
  open: boolean;
  turn: number;
  question: string | null;
  draft: InterviewDraft | null;
  provider: string;
  objectId: string | null;
}

export interface InterviewPanel {
  state(): InterviewPanelState;
  dispose(): void;
}

interface Session {
  objectId: string;
  context: InterviewContext;
  question: InterviewQuestion;
  turn: number;
  previousQuestions: string[];
  draft: InterviewDraft | null;
  busy: boolean;
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element #${id}`);
  return found as T;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function text(value: string): string {
  return value.trim();
}

export function mountInterviewPanel(
  editor: SceneEditor,
  hooks: InterviewPanelHooks = {},
): InterviewPanel {
  const startButton = element<HTMLButtonElement>("interview-start");
  const hint = element<HTMLElement>("interview-hint");
  const dialog = element<HTMLDialogElement>("interview-dialog");
  const title = element<HTMLElement>("interview-title");
  const subtitle = element<HTMLElement>("interview-sub");
  const closeButton = element<HTMLButtonElement>("interview-close");
  const log = element<HTMLElement>("interview-log");
  const compose = element<HTMLElement>("interview-compose");
  const answer = element<HTMLTextAreaElement>("interview-answer");
  const sendButton = element<HTMLButtonElement>("interview-send");
  const skipButton = element<HTMLButtonElement>("interview-skip");
  const preview = element<HTMLElement>("interview-preview");
  const draftTitle = element<HTMLInputElement>("interview-draft-title");
  const draftBody = element<HTMLTextAreaElement>("interview-draft-body");
  const draftYear = element<HTMLInputElement>("interview-draft-year");
  const quote = element<HTMLElement>("interview-quote");
  const confidence = element<HTMLElement>("interview-confidence");
  const confirmButton = element<HTMLButtonElement>("interview-confirm");
  const retryButton = element<HTMLButtonElement>("interview-retry");
  const progress = element<HTMLElement>("interview-progress");
  const endButton = element<HTMLButtonElement>("interview-end");

  let session: Session | null = null;

  function toast(message: string): void {
    hooks.onToast?.(message);
  }

  function fail(error: unknown): void {
    const normalized = asError(error);
    hooks.onError?.(normalized);
    toast(normalized.message);
  }

  function addMessage(role: "assistant" | "user" | "system", message: string): void {
    const item = document.createElement("div");
    item.className = `interview-message ${role}`;
    const label = document.createElement("span");
    label.className = "interview-message-role";
    label.textContent =
      role === "assistant" ? "共同回忆者" : role === "user" ? "你" : "系统";
    const body = document.createElement("p");
    body.textContent = message;
    item.append(label, body);
    log.append(item);
    log.scrollTop = log.scrollHeight;
  }

  function renderTrigger(): void {
    const object = editor.selectedObject;
    const open = dialog.open;
    startButton.disabled = object === null || open;
    if (open) {
      hint.textContent = "访谈进行中";
      return;
    }
    hint.textContent =
      object === null
        ? "先选中物件，再发起一轮访谈"
        : `围绕「${object.name}」发起一轮访谈`;
  }

  function renderProgress(): void {
    if (session === null) {
      progress.textContent = "第 1 轮";
      return;
    }
    const confirmed = session.context.confirmedMemories.length;
    progress.textContent = `第 ${session.turn + 1} 轮 · ${session.context.focusObject.name} · 已确认 ${confirmed} 条`;
  }

  function showCompose(): void {
    preview.hidden = true;
    compose.hidden = false;
    answer.focus();
  }

  function showPreview(draft: InterviewDraft): void {
    draftTitle.value = draft.title;
    draftBody.value = draft.body;
    draftYear.value = draft.year === null ? "" : String(draft.year);
    quote.textContent = draft.sourceQuote;
    const percent = Math.round(draft.confidence * 100);
    confidence.textContent = isDraftConfidence(draft.confidence)
      ? `可信度 ${percent}% · 需核对`
      : `可信度 ${percent}%`;
    confidence.classList.toggle("low", isDraftConfidence(draft.confidence));
    compose.hidden = true;
    preview.hidden = false;
    confirmButton.disabled = false;
  }

  function readDraftEdits(): { title: string; body: string; year: number | null } {
    const yearText = draftYear.value.trim();
    const year = yearText.length === 0 ? null : Number(yearText);
    if (year !== null && (!Number.isInteger(year) || year < 1800 || year > 2100)) {
      throw new Error("年份需要是 1800～2100 的整数，或留空");
    }
    return {
      title: text(draftTitle.value),
      body: draftBody.value.trim(),
      year,
    };
  }

  async function askNext(): Promise<void> {
    if (session === null) return;
    const question = await fixedScriptProvider.question({
      context: session.context,
      turn: session.turn,
      previousQuestions: session.previousQuestions,
    });
    session.question = question;
    session.previousQuestions.push(question.question);
    addMessage("assistant", question.question);
    renderProgress();
    showCompose();
  }

  async function start(): Promise<void> {
    if (dialog.open) return;
    const object = editor.selectedObject;
    const state = editor.snapshot();
    if (!object || !state) {
      toast("先选中一个物件，再发起访谈");
      return;
    }

    const context = buildInterviewContext(state, object.id);
    session = {
      objectId: object.id,
      context,
      question: {
        question: "",
        targetObjectId: object.id,
        intent: "opening",
        evidenceObjectIds: [object.id],
      },
      turn: 0,
      previousQuestions: [],
      draft: null,
      busy: false,
    };
    log.replaceChildren();
    preview.hidden = true;
    compose.hidden = false;
    answer.value = "";
    title.textContent = `关于「${object.name}」`;
    subtitle.textContent = `${fixedScriptProvider.label} · 只引用已确认记忆`;
    dialog.showModal();
    renderTrigger();
    addMessage("system", "这是一次固定脚本访谈：问题由本地规则生成，不会补全姓名、日期或地址。");
    try {
      await askNext();
    } catch (error) {
      fail(error);
      close();
    }
  }

  function close(): void {
    if (dialog.open) dialog.close();
  }

  async function send(): Promise<void> {
    if (session === null || session.busy) return;
    const raw = answer.value.trim();
    if (raw.length < 4) {
      toast("再多说一点，至少四个字才能整理成记忆");
      answer.focus();
      return;
    }
    session.busy = true;
    sendButton.disabled = true;
    sendButton.textContent = "整理中…";
    addMessage("user", raw);
    try {
      const result = await requestDrafts(fixedScriptProvider, {
        context: session.context,
        question: session.question,
        answer: raw,
      });
      if (result.fallbackUsed) {
        addMessage("system", "模型输出未通过来源校验，本轮已回退固定脚本。");
      }
      const draft = result.drafts[0];
      if (!draft) {
        throw new Error("没有抽取到可确认的记忆");
      }
      session.draft = draft;
      addMessage("assistant", "我把它整理成了一条草稿。来源原话在下面，确认后才会入库。");
      showPreview(draft);
    } catch (error) {
      addMessage("system", `整理失败：${asError(error).message}。可以改写回答再试一次。`);
      fail(error);
    } finally {
      session.busy = false;
      sendButton.disabled = false;
      sendButton.textContent = "发送回答";
    }
  }

  async function confirm(): Promise<void> {
    if (session === null || session.draft === null) return;
    const draft = session.draft;
    try {
      const edits = readDraftEdits();
      if (edits.title.length === 0) {
        toast("标题不能为空");
        draftTitle.focus();
        return;
      }
      if (edits.body.length === 0) {
        toast("正文不能为空");
        draftBody.focus();
        return;
      }
      const entry: MemoryEntry | null = editor.addMemory({
        objectId: session.objectId,
        title: edits.title,
        body: edits.body,
        year: edits.year,
        provenance: "user_oral",
        sourceQuote: draft.sourceQuote,
      });
      if (!entry) throw new Error("写入记忆失败");
      editor.setMemoryStatus(entry.id, "confirmed");
      addMessage("assistant", `已记下「${entry.title}」，状态为已确认。`);
      toast(`已确认「${entry.title}」`);

      const snapshot = editor.snapshot();
      if (!snapshot) throw new Error("项目状态不可用");
      const nextContext = buildInterviewContext(snapshot, session.objectId);
      session = {
        ...session,
        context: nextContext,
        draft: null,
        turn: session.turn + 1,
      };
      answer.value = "";
      showCompose();
      await askNext();
    } catch (error) {
      fail(error);
    }
  }

  async function skip(): Promise<void> {
    if (session === null || session.busy) return;
    addMessage("system", "跳过这题，继续下一个问题。");
    session.turn += 1;
    answer.value = "";
    try {
      await askNext();
    } catch (error) {
      fail(error);
    }
  }

  function retry(): void {
    if (session === null) return;
    session.draft = null;
    showCompose();
  }

  startButton.addEventListener("click", () => {
    void start();
  });
  closeButton.addEventListener("click", close);
  endButton.addEventListener("click", () => {
    toast("访谈已结束");
    close();
  });
  sendButton.addEventListener("click", () => {
    void send();
  });
  skipButton.addEventListener("click", () => {
    void skip();
  });
  confirmButton.addEventListener("click", () => {
    void confirm();
  });
  retryButton.addEventListener("click", retry);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("close", () => {
    session = null;
    renderTrigger();
  });
  answer.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void send();
    }
  });

  const unsubscribe = editor.subscribe(renderTrigger);
  renderTrigger();

  return {
    state: () => ({
      open: dialog.open,
      turn: session?.turn ?? 0,
      question: session?.question.question ?? null,
      draft: session?.draft ?? null,
      provider: fixedScriptProvider.id,
      objectId: session?.objectId ?? null,
    }),
    dispose: () => {
      unsubscribe();
      close();
    },
  };
}
