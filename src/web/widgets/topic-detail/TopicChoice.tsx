/**
 * The choice that sets a topic's status, below the comparison table: the
 * actions that need no option, and the unsent choice with its reason.
 */
import { For, onSettled, Show } from "solid-js";
import { ACTION_LABELS, choiceLabel, type Choice, type StatusAction } from "../../features/draft/model.ts";
import { ComparisonTable } from "../../entities/option/ComparisonTable.tsx";
import type { OptionId, Topic } from "../../shared/api/types.ts";

type Props = {
  topic: Topic;
  choice: Choice | null;
  /** The chosen decision lacks an option and cannot be sent. */
  needsOption: boolean;
  readonly: boolean;
  /** A submission is under way: what it contains must not change. */
  sending: boolean;
  onChoose: (action: StatusAction, option: OptionId | null) => void;
  onReason: (text: string) => void;
  onWithdraw: () => void;
};

export const TopicChoice = (props: Props) => {
  let reason: HTMLInputElement | undefined;
  const hasOptions = () => props.topic.options.length > 0;
  const locked = () => props.readonly || props.sending;
  const decided = () => props.topic.status === "decided";
  const actions = (): readonly StatusAction[] =>
    hasOptions() ? ["investigate", "defer"] : ["decide", "investigate", "defer"];
  const choose = (action: StatusAction, option: OptionId | null) => {
    props.onChoose(action, option);
    onSettled(() => reason?.focus());
  };
  return (
    <div class="section" data-testid="choice">
      <div class="section-title">
        <span>{hasOptions() ? "比較表（ID・並び順固定）" : "決定"}</span>
        <Show when={hasOptions() && !decided() && !props.readonly}>
          <span class="section-hint">案を押して決定</span>
        </Show>
      </div>
      <Show when={hasOptions()}>
        <ComparisonTable
          options={props.topic.options}
          recommended={props.topic.recommended_option}
          selected={decided() ? props.topic.decided_option : (props.choice?.option ?? null)}
          decided={decided()}
          disabled={locked()}
          onSelect={(id) => choose("decide", id)}
        />
      </Show>
      <div class="choice">
        <Show
          when={!decided()}
          fallback={
            <Show when={!props.readonly}>
              <span class="choice-label">決定済み。質問や補足は会話に書けます</span>
            </Show>
          }
        >
          <div class="choice-actions">
            <span class="choice-label">{hasOptions() ? "案を選ばずに" : "この論点を"}</span>
            <For each={actions()}>
              {(action) => (
                <button
                  class={["act-btn", { [`active-${action}`]: props.choice?.action === action }]}
                  data-action={action}
                  aria-pressed={props.choice?.action === action ? "true" : "false"}
                  disabled={locked()}
                  onClick={() => choose(action, null)}
                >
                  {ACTION_LABELS[action]}
                </button>
              )}
            </For>
          </div>
          <Show when={props.choice}>
            {(c) => (
              <div class="choice-box" data-testid="choice-box">
                <strong>{choiceLabel(c())}</strong>
                <input
                  ref={(el) => (reason = el)}
                  class="comment-input"
                  aria-label="理由（任意）"
                  placeholder="理由や条件（任意）"
                  disabled={locked()}
                  value={c().reason}
                  onInput={(e) => props.onReason(e.currentTarget.value)}
                />
                <span class="unsent-mark">未送信</span>
                <button class="link-btn" disabled={locked()} onClick={() => props.onWithdraw()}>
                  取り消す
                </button>
              </div>
            )}
          </Show>
          <Show when={props.needsOption}>
            <div class="dock-hint">案が追加されました。表から案を選んでください</div>
          </Show>
        </Show>
      </div>
    </div>
  );
};
