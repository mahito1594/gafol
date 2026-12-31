/**
 * Decoding of drafts kept in sessionStorage. The stored text may have been
 * written by an earlier version of the page (one draft per topic), so it is
 * untrusted: earlier drafts are converted, anything unreadable is dropped.
 */
import * as v from "valibot";
import type { HumanAction, OptionId } from "../../shared/api/types.ts";
import type { Draft, Drafts, TopicDraft } from "./model.ts";

const ACTIONS = ["decide", "investigate", "defer", "question"] as const satisfies readonly HumanAction[];

const DraftSchema = v.object({
  action: v.nullable(v.picklist(ACTIONS)),
  option: v.nullable(v.string()),
  comment: v.string(),
});

const TopicDraftSchema = v.object({ current: DraftSchema, questions: v.array(v.string()) });

const toDraft = (d: v.InferOutput<typeof DraftSchema>): Draft => ({ ...d, option: d.option as OptionId | null });

const parseTopicDraft = (raw: unknown): TopicDraft | null => {
  const now = v.safeParse(TopicDraftSchema, raw);
  if (now.success) return { current: toDraft(now.output.current), questions: now.output.questions };
  const single = v.safeParse(DraftSchema, raw);
  return single.success ? { current: toDraft(single.output), questions: [] } : null;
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
