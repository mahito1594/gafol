/**
 * Unsent reactions ("drafts") per topic, as pure functions.
 *
 * Each topic has one draft being edited in the decision dock and a list of
 * questions set aside to be sent with it. The edited draft is queued for
 * sending once it has an action, so a single reaction needs no extra step;
 * only the second and later questions have to be added explicitly. Reactions
 * that set the status exist only as the edited draft, hence at most one per
 * topic. Interactions in the dock and the comparison table map to the
 * transitions below.
 */
import type {
  BoardState,
  HumanAction,
  OptionId,
  SubmittedResponse,
  Topic,
  TopicId,
} from "../../shared/api/types.ts";

export type Draft = {
  readonly action: HumanAction | null;
  readonly option: OptionId | null;
  readonly comment: string;
};

export type TopicDraft = {
  /** The reaction being edited in the dock. */
  readonly current: Draft;
  /** Questions added with "＋ 質問をもう1件", oldest first. */
  readonly questions: readonly string[];
};

export type Drafts = Readonly<Record<string, TopicDraft>>;

export const EMPTY_DRAFT: Draft = { action: null, option: null, comment: "" };
export const EMPTY_TOPIC_DRAFT: TopicDraft = { current: EMPTY_DRAFT, questions: [] };

export const isQueued = (d: Draft | undefined): d is Draft & { action: HumanAction } =>
  d !== undefined && d.action !== null;

const defaultOption = (topic: Topic): OptionId | null =>
  (topic.options.find((o) => o.recommended) ?? topic.options[0])?.id ?? null;

/** Pressing an action button; "decide" preselects the recommended option. */
export const chooseAction = (d: Draft | undefined, action: HumanAction, topic: Topic): Draft => {
  const base = d ?? EMPTY_DRAFT;
  return {
    ...base,
    action,
    option: action === "decide" && base.option === null ? defaultOption(topic) : base.option,
  };
};

/** Clicking a table row or option chip; without an action yet this means "decide". */
export const pickOption = (d: Draft | undefined, option: OptionId): Draft => {
  const base = d ?? EMPTY_DRAFT;
  return { ...base, option, action: base.action ?? "decide" };
};

/** Typing a comment; starting to type without an action means "question". */
export const typeComment = (d: Draft | undefined, comment: string): Draft => {
  const base = d ?? EMPTY_DRAFT;
  return {
    ...base,
    comment,
    action: base.action ?? (comment.trim() === "" ? null : "question"),
  };
};

/** Apply a transition of the edited draft, keeping the added questions. */
export const editCurrent = (t: TopicDraft, f: (d: Draft) => Draft): TopicDraft => ({ ...t, current: f(t.current) });

/** True if the dock holds a comment that can be added as a question. */
export const canAddQuestion = (t: TopicDraft): boolean => t.current.comment.trim() !== "";

/**
 * Move the comment into the added questions and empty the input. A chosen
 * decide, investigate or defer stays selected, without the comment.
 */
export const addQuestion = (t: TopicDraft): TopicDraft => {
  if (!canAddQuestion(t)) return t;
  const { action } = t.current;
  return {
    current: action === null || action === "question" ? EMPTY_DRAFT : { ...t.current, comment: "" },
    questions: [...t.questions, t.current.comment.trim()],
  };
};

export const editQuestion = (t: TopicDraft, index: number, text: string): TopicDraft => ({
  ...t,
  questions: t.questions.map((q, i) => (i === index ? text : q)),
});

export const removeQuestion = (t: TopicDraft, index: number): TopicDraft => ({
  ...t,
  questions: t.questions.filter((_, i) => i !== index),
});

/** Added questions that will be sent; one emptied while editing is left out. */
const sendableQuestions = (t: TopicDraft): string[] => t.questions.map((q) => q.trim()).filter((q) => q !== "");

/**
 * True for a "decide" draft that cannot be sent: the topic has options but
 * none is chosen (e.g. options were added after the draft was made).
 */
export const needsOption = (d: Draft | undefined, topic: Topic): boolean =>
  isQueued(d) && d.action === "decide" && d.option === null && topic.options.length > 0;

/** Topics whose edited draft cannot be sent yet, in board order. */
export const incompleteTopics = (drafts: Drafts, board: BoardState): TopicId[] =>
  board.topics.filter((t) => needsOption(drafts[t.id]?.current, t)).map((t) => t.id);

/** Number of reactions that will be sent for one topic. */
const topicCount = (t: TopicDraft): number => sendableQuestions(t).length + (isQueued(t.current) ? 1 : 0);

export const queuedCount = (drafts: Drafts): number =>
  Object.values(drafts).reduce((n, t) => n + topicCount(t), 0);

/**
 * Queued drafts as API responses: topics in board order and, within a topic,
 * the added questions before the edited draft (the order they were written).
 * Drafts of topics that no longer exist are dropped; the option is sent only
 * with "decide".
 */
export const toResponses = (drafts: Drafts, board: BoardState): SubmittedResponse[] =>
  board.topics.flatMap((t) => {
    const draft = drafts[t.id];
    if (!draft) return [];
    const questions = sendableQuestions(draft).map(
      (comment): SubmittedResponse => ({ topic_id: t.id, action: "question", comment }),
    );
    const d = draft.current;
    if (!isQueued(d)) return questions;
    const comment = d.comment.trim();
    return [
      ...questions,
      {
        topic_id: t.id,
        action: d.action,
        ...(d.action === "decide" && d.option !== null && t.options.length > 0 ? { chosen_option: d.option } : {}),
        ...(comment ? { comment } : {}),
      },
    ];
  });

export const withoutTopics = (drafts: Drafts, ids: readonly TopicId[]): Drafts =>
  Object.fromEntries(Object.entries(drafts).filter(([id]) => !ids.includes(id as TopicId)));

export const ACTION_LABELS: Record<HumanAction, string> = {
  decide: "決定",
  investigate: "要調査",
  defer: "保留",
  question: "質問",
};

/** Sidebar badge text, e.g. "◆ 決定:A +質問2" or "◆ 質問2"; null if nothing is queued. */
export const badgeLabel = (t: TopicDraft): string | null => {
  const total = topicCount(t);
  if (total === 0) return null;
  const d = t.current;
  if (!isQueued(d) || d.action === "question") return `◆ ${ACTION_LABELS.question}${total > 1 ? total : ""}`;
  const label = `◆ ${ACTION_LABELS[d.action]}${d.action === "decide" && d.option ? `:${d.option}` : ""}`;
  return total > 1 ? `${label} +${ACTION_LABELS.question}${total - 1}` : label;
};
