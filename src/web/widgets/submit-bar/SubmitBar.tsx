/** Slim full-width bottom bar: unsent count, release the agent, send everything. */
import { Show } from "solid-js";
import type { UnsentSummary } from "../../features/draft/model.ts";

type Props = {
  unsent: UnsentSummary;
  readonly: boolean;
  agentWaiting: boolean;
  busy: boolean;
  notice: { kind: "info" | "error"; text: string } | null;
  onRelease: () => void;
  onSubmit: () => void;
};

export const SubmitBar = (props: Props) => (
  <footer class="submit-bar">
    <div class="submit-summary" data-testid="submit-summary">
      <Show
        when={props.notice}
        fallback={`未送信 ${props.unsent.count} 件${props.unsent.breakdown ? `（${props.unsent.breakdown}）` : ""}`}
      >
        {(n) => <span class={["notice", n().kind]}>{n().text}</span>}
      </Show>
    </div>
    <div class="submit-actions">
      <Show when={props.unsent.written > 0}>
        <span class="written-hint" data-testid="written-hint">
          書きかけ {props.unsent.written} 件（送信に含まない）
        </span>
      </Show>
      <button
        class="btn subtle"
        title={props.agentWaiting ? "" : "待機中のエージェントはいません"}
        disabled={props.readonly || props.busy || !props.agentWaiting}
        onClick={() => props.onRelease()}
      >
        チャットへ戻る (待機解除)
      </button>
      <button
        class="btn primary"
        data-testid="submit"
        disabled={props.readonly || props.busy || props.unsent.count === 0}
        onClick={() => props.onSubmit()}
      >
        返答を送信 ({props.unsent.count})
      </button>
    </div>
  </footer>
);
