/**
 * Decoding of drafts kept in sessionStorage. The stored text may have been
 * written by an earlier version of the page, so it is untrusted: the format
 * with a single reaction per topic is converted, anything else is dropped.
 */
import * as v from "valibot";
import type { OptionId } from "../../shared/api/types.ts";
import { EMPTY_TOPIC_DRAFT, type Choice, type Drafts, type StatusAction, type TopicDraft } from "./model.ts";

const STATUS_ACTIONS = ["decide", "investigate", "defer"] as const satisfies readonly StatusAction[];

const TopicDraftSchema = v.object({
  text: v.string(),
  questions: v.pipe(
    v.array(
      v.object({
        id: v.number(),
        comment: v.pipe(v.string(), v.trim()),
        edit: v.optional(v.nullable(v.string()), null),
      }),
    ),
    v.filterItems((q) => q.comment !== ""),
  ),
  choice: v.nullable(
    v.object({ action: v.picklist(STATUS_ACTIONS), option: v.nullable(v.string()), reason: v.string() }),
  ),
});

/** Earlier format: one reaction per topic, whatever its kind. */
const SingleDraftSchema = v.object({
  action: v.nullable(v.picklist([...STATUS_ACTIONS, "question"])),
  option: v.nullable(v.string()),
  comment: v.string(),
});

/**
 * The server checks option ids, so a stored one only needs to be a string.
 * A reason is a single line now; the earlier format allowed line breaks.
 */
const toChoice = (action: StatusAction, option: string | null, reason: string): Choice => ({
  action,
  option: action === "decide" ? (option as OptionId | null) : null,
  reason: reason.replace(/\r\n?|\n/g, " "),
});

const parseTopicDraft = (raw: unknown): TopicDraft | null => {
  const now = v.safeParse(TopicDraftSchema, raw);
  if (now.success) {
    const { choice, ...rest } = now.output;
    return { ...rest, choice: choice && toChoice(choice.action, choice.option, choice.reason) };
  }
  const single = v.safeParse(SingleDraftSchema, raw);
  if (!single.success) return null;
  const { action, option, comment } = single.output;
  // A question was never confirmed with Enter, so it goes back to the input.
  return action === null || action === "question"
    ? { ...EMPTY_TOPIC_DRAFT, text: comment }
    : { ...EMPTY_TOPIC_DRAFT, choice: toChoice(action, option, comment) };
};

export const parseDrafts = (text: string | null): Drafts => {
  if (text === null) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {};
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).flatMap(([id, value]) => {
      const draft = parseTopicDraft(value);
      return draft ? [[id, draft]] : [];
    }),
  );
};
