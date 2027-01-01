/**
 * Unsent reactions ("drafts") per topic, as pure functions.
 *
 * Deciding and talking are entered in different places. The comparison table
 * holds at most one choice per topic that sets its status (decide,
 * investigate, defer); it is unsent from the moment it is made. The message
 * input adds questions to the topic's thread, where they stay unsent. Text
 * still in the input is not part of a submission.
 */
import type {
  BoardState,
  HumanAction,
  OptionId,
  SubmittedResponse,
  Topic,
  TopicId,
} from "../../shared/api/types.ts";

export type StatusAction = Exclude<HumanAction, "question">;

/** The unsent reaction that sets the topic's status. */
export type Choice = {
  readonly action: StatusAction;
  /** Set for "decide" on a topic with options, otherwise null. */
  readonly option: OptionId | null;
  readonly reason: string;
};

/** A question added to the thread but not sent yet. */
export type Question = { readonly id: number; readonly comment: string };

export type TopicDraft = {
  /** What is in the message input. */
  readonly text: string;
  /** Oldest first. */
  readonly questions: readonly Question[];
  readonly choice: Choice | null;
};

export type Drafts = Readonly<Record<string, TopicDraft>>;

export const EMPTY_TOPIC_DRAFT: TopicDraft = { text: "", questions: [], choice: null };

// ---------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------

export const typeText = (d: TopicDraft, text: string): TopicDraft => ({ ...d, text });

/** Move the text in the input to the end of the unsent questions. */
export const addQuestion = (d: TopicDraft): TopicDraft => {
  const comment = d.text.trim();
  if (comment === "") return d;
  const id = Math.max(0, ...d.questions.map((q) => q.id)) + 1;
  return { ...d, text: "", questions: [...d.questions, { id, comment }] };
};

export const editQuestion = (d: TopicDraft, id: number, comment: string): TopicDraft => ({
  ...d,
  questions: d.questions.map((q) => (q.id === id ? { ...q, comment } : q)),
});

export const removeQuestion = (d: TopicDraft, id: number): TopicDraft => ({
  ...d,
  questions: d.questions.filter((q) => q.id !== id),
});

const hasText = (q: Question): boolean => q.comment.trim() !== "";

/** End editing a question: one left without text is removed. */
export const finishQuestion = (d: TopicDraft, id: number): TopicDraft => ({
  ...d,
  questions: d.questions.filter((q) => q.id !== id || hasText(q)),
});

/** Make a choice. It replaces an earlier one but keeps the reason already written. */
export const choose = (d: TopicDraft, action: StatusAction, option: OptionId | null = null): TopicDraft => ({
  ...d,
  choice: { action, option, reason: d.choice?.reason ?? "" },
});

export const typeReason = (d: TopicDraft, reason: string): TopicDraft =>
  d.choice ? { ...d, choice: { ...d.choice, reason } } : d;

export const withdrawChoice = (d: TopicDraft): TopicDraft => ({ ...d, choice: null });

// ---------------------------------------------------------------------------
// What will be sent
// ---------------------------------------------------------------------------

/** A decision that reached the agent is final, so a leftover choice no longer counts. */
export const activeChoice = (d: TopicDraft, topic: Topic): Choice | null =>
  topic.status === "decided" ? null : d.choice;

const unsentQuestions = (d: TopicDraft): readonly Question[] => d.questions.filter(hasText);

/**
 * True for a decision that cannot be sent: the topic has options but none is
 * chosen (options were added after the choice was made).
 */
export const needsOption = (d: TopicDraft, topic: Topic): boolean => {
  const choice = activeChoice(d, topic);
  return choice?.action === "decide" && choice.option === null && topic.options.length > 0;
};

const draftOf = (drafts: Drafts, topic: Topic): TopicDraft => drafts[topic.id] ?? EMPTY_TOPIC_DRAFT;

/** Topics with a decision that cannot be sent yet, in board order. */
export const incompleteTopics = (drafts: Drafts, board: BoardState): TopicId[] =>
  board.topics.filter((t) => needsOption(draftOf(drafts, t), t)).map((t) => t.id);

/**
 * Unsent reactions as API responses: topics in board order and, within a
 * topic, the questions in the order added, then the choice.
 */
export const toResponses = (drafts: Drafts, board: BoardState): SubmittedResponse[] =>
  board.topics.flatMap((t) => {
    const d = draftOf(drafts, t);
    const questions = unsentQuestions(d).map(
      (q): SubmittedResponse => ({ topic_id: t.id, action: "question", comment: q.comment.trim() }),
    );
    const choice = activeChoice(d, t);
    if (!choice) return questions;
    const comment = choice.reason.trim();
    return [
      ...questions,
      {
        topic_id: t.id,
        action: choice.action,
        ...(choice.action === "decide" && choice.option !== null ? { chosen_option: choice.option } : {}),
        ...(comment ? { comment } : {}),
      },
    ];
  });

/**
 * Drafts after `sent` was delivered. Text in the input stays, and so does
 * anything added or changed while the submission was under way.
 */
export const withoutSent = (now: Drafts, sent: Drafts): Drafts =>
  Object.fromEntries(
    Object.entries(now).map(([id, d]) => {
      const s = sent[id];
      if (!s) return [id, d];
      return [
        id,
        {
          ...d,
          questions: d.questions.filter((q) => !s.questions.includes(q)),
          choice: d.choice === s.choice ? null : d.choice,
        },
      ];
    }),
  );

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

export const ACTION_LABELS: Record<HumanAction, string> = {
  decide: "決定",
  investigate: "要追加調査",
  defer: "保留",
  question: "質問",
};

/** E.g. "決定：案B" or "保留". */
export const choiceLabel = (c: Choice): string =>
  `${ACTION_LABELS[c.action]}${c.option !== null ? `：案${c.option}` : ""}`;

/** Sidebar badge text, e.g. "◆ 決定:A +質問2" or "◆ 質問2"; null if nothing is unsent. */
export const badgeLabel = (d: TopicDraft, topic: Topic): string | null => {
  const questions = unsentQuestions(d).length;
  const choice = activeChoice(d, topic);
  if (choice) {
    const label = `◆ ${ACTION_LABELS[choice.action]}${choice.option !== null ? `:${choice.option}` : ""}`;
    return questions > 0 ? `${label} +${ACTION_LABELS.question}${questions}` : label;
  }
  if (questions === 0) return null;
  return `◆ ${ACTION_LABELS.question}${questions > 1 ? questions : ""}`;
};

export type UnsentSummary = {
  /** Reactions that will be sent. */
  readonly count: number;
  /** What they are, e.g. "決定：案B、質問 2"; empty if there are none. */
  readonly breakdown: string;
  /** Topics whose input holds text that will not be sent. */
  readonly written: number;
};

export const summarize = (drafts: Drafts, board: BoardState): UnsentSummary => {
  const choices = board.topics.flatMap((t) => activeChoice(draftOf(drafts, t), t) ?? []);
  const questions = board.topics.reduce((n, t) => n + unsentQuestions(draftOf(drafts, t)).length, 0);
  return {
    count: choices.length + questions,
    breakdown: [
      ...choices.map(choiceLabel),
      ...(questions > 0 ? [`${ACTION_LABELS.question} ${questions}`] : []),
    ].join("、"),
    written: board.topics.filter((t) => draftOf(drafts, t).text.trim() !== "").length,
  };
};
