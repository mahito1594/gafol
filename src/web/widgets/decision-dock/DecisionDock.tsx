/**
 * Decision dock: fixed at the bottom of the right pane so the table and the
 * diagram above stay visible while reacting.
 */
import { For, Show } from "solid-js";
import { isQueued, needsOption, type Draft } from "../../features/draft/model.ts";
import type { HumanAction, OptionId, Topic } from "../../shared/api/types.ts";

type Props = {
  topic: Topic;
  draft: Draft | undefined;
  readonly: boolean;
  onAction: (a: HumanAction) => void;
  onOption: (id: OptionId) => void;
  onComment: (text: string) => void;
  onClear: () => void;
};

const ACTIONS: readonly { action: HumanAction; label: string }[] = [
  { action: "decide", label: "✓ 決定" },
  { action: "investigate", label: "🔍 要追加調査" },
  { action: "defer", label: "⏸ 保留" },
  { action: "question", label: "？ 質問・前提議論" },
];

export const DecisionDock = (props: Props) => (
  <div class={["decision-dock", { readonly: props.readonly }]}>
    <div class="decision-dock-top">
      <div class="action-buttons">
        <span class="dock-label">この論点への反応:</span>
        <For each={ACTIONS}>
          {(a) => (
            <button
              class={["act-btn", { [`active-${a.action}`]: props.draft?.action === a.action }]}
              data-action={a.action}
              disabled={props.readonly}
              onClick={() => props.onAction(a.action)}
            >
              {a.label}
            </button>
          )}
        </For>
        <Show when={props.topic.options.length > 0}>
          <span class="option-picker">
            <span class="dock-label">案:</span>
            <For each={props.topic.options}>
              {(o) => (
                <button
                  class={["opt-chip", { selected: props.draft?.option === o.id }]}
                  data-chip={o.id}
                  disabled={props.readonly}
                  onClick={() => props.onOption(o.id)}
                >
                  {o.id}
                </button>
              )}
            </For>
          </span>
        </Show>
      </div>
      <Show when={isQueued(props.draft)}>
        <button class="btn subtle small" disabled={props.readonly} onClick={() => props.onClear()}>
          反応を取り消す
        </button>
      </Show>
    </div>
    <Show when={needsOption(props.draft, props.topic)}>
      <div class="dock-hint">案を選んでください（決定には案の指定が必要です）</div>
    </Show>
    <div class="comment-row">
      <textarea
        class="comment-input"
        rows={1}
        disabled={props.readonly}
        placeholder={props.readonly ? "クローズ済みのセッションです" : `論点 #${props.topic.id} への条件・質問・補足を短く記入（任意）`}
        value={props.draft?.comment ?? ""}
        onInput={(e) => props.onComment(e.currentTarget.value)}
      />
    </div>
  </div>
);
