/**
 * Unsent reactions ("drafts") per topic, as pure functions.
 *
 * A draft is queued for sending once it has an action. Interactions in the
 * decision dock and the comparison table map to the transitions below.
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

export type Drafts = Readonly<Record<string, Draft>>;

export const EMPTY_DRAFT: Draft = { action: null, option: null, comment: "" };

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

/**
 * True for a "decide" draft that cannot be sent: the topic has options but
 * none is chosen (e.g. options were added after the draft was made).
 */
export const needsOption = (d: Draft | undefined, topic: Topic): boolean =>
  isQueued(d) && d.action === "decide" && d.option === null && topic.options.length > 0;

/** Topics whose queued draft cannot be sent yet, in board order. */
export const incompleteTopics = (drafts: Drafts, board: BoardState): TopicId[] =>
  board.topics.filter((t) => needsOption(drafts[t.id], t)).map((t) => t.id);

export const queuedCount = (drafts: Drafts): number => Object.values(drafts).filter(isQueued).length;

/**
 * Queued drafts as API responses, in board order. Drafts of topics that no
 * longer exist are dropped; the option is sent only with "decide".
 */
export const toResponses = (drafts: Drafts, board: BoardState): SubmittedResponse[] =>
  board.topics.flatMap((t) => {
    const d = drafts[t.id];
    if (!isQueued(d)) return [];
    const comment = d.comment.trim();
    return [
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

/** Sidebar badge text, e.g. "◆ 決定:A". */
export const badgeLabel = (d: Draft & { action: HumanAction }): string =>
  `◆ ${ACTION_LABELS[d.action]}${d.action === "decide" && d.option ? `:${d.option}` : ""}`;
