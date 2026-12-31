/**
 * Decision dock: fixed at the bottom of the right pane so the table and the
 * diagram above stay visible while reacting.
 */
import { For, Show } from "solid-js";
import { canAddQuestion, isQueued, needsOption, type TopicDraft } from "../../features/draft/model.ts";
import type { HumanAction, OptionId, Topic } from "../../shared/api/types.ts";

type Props = {
  topic: Topic;
  draft: TopicDraft;
  readonly: boolean;
  onAction: (a: HumanAction) => void;
  onOption: (id: OptionId) => void;
  onComment: (text: string) => void;
  onClear: () => void;
  onAddQuestion: () => void;
  onEditQuestion: (index: number, text: string) => void;
  onRemoveQuestion: (index: number) => void;
};

const ACTIONS: readonly { action: HumanAction; label: string }[] = [
  { action: "decide", label: "✓ 決定" },
  { action: "investigate", label: "🔍 要追加調査" },
  { action: "defer", label: "⏸ 保留" },
  { action: "question", label: "？ 質問・前提議論" },
];

export const DecisionDock = (props: Props) => {
  let input!: HTMLTextAreaElement;
  return (
    <div class={["decision-dock", { readonly: props.readonly }]}>
      <div class="decision-dock-top">
        <div class="action-buttons">
          <span class="dock-label">この論点への反応:</span>
          <For each={ACTIONS}>
            {(a) => (
              <button
                class={["act-btn", { [`active-${a.action}`]: props.draft.current.action === a.action }]}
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
                    class={["opt-chip", { selected: props.draft.current.option === o.id }]}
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
        <Show when={isQueued(props.draft.current)}>
          <button class="btn subtle small" disabled={props.readonly} onClick={() => props.onClear()}>
            反応を取り消す
          </button>
        </Show>
      </div>
      <Show when={needsOption(props.draft.current, props.topic)}>
        <div class="dock-hint">案を選んでください（決定には案の指定が必要です）</div>
      </Show>
      <Show when={props.draft.questions.length > 0}>
        <div class="queued-questions" data-testid="queued-questions">
          {/* Not keyed by text: a row must survive while its question is edited. */}
          <For each={props.draft.questions} keyed={false}>
            {(q, i) => (
              <div class="queued-question">
                <span class="mini-badge queued">質問 {i + 1}</span>
                <textarea
                  class="comment-input"
                  rows={1}
                  aria-label={`送信前の質問 ${i + 1}`}
                  disabled={props.readonly}
                  value={q()}
                  onInput={(e) => props.onEditQuestion(i, e.currentTarget.value)}
                />
                <button class="btn subtle small" disabled={props.readonly} onClick={() => props.onRemoveQuestion(i)}>
                  削除
                </button>
              </div>
            )}
          </For>
        </div>
      </Show>
      <div class="comment-row">
        <textarea
          ref={input}
          class="comment-input"
          rows={1}
          disabled={props.readonly}
          placeholder={props.readonly ? "クローズ済みのセッションです" : `論点 #${props.topic.id} への条件・質問・補足を短く記入（任意）`}
          value={props.draft.current.comment}
          onInput={(e) => props.onComment(e.currentTarget.value)}
        />
        <button
          class="btn"
          data-testid="add-question"
          title="入力中のコメントを質問として追加し、続けて次を書けるようにします（1件だけなら押さなくても送信されます）"
          disabled={props.readonly || !canAddQuestion(props.draft)}
          onClick={() => {
            props.onAddQuestion();
            input.focus();
          }}
        >
          ＋ 質問をもう1件
        </button>
      </div>
    </div>
  );
};
