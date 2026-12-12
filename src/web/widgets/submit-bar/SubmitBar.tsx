/** Slim full-width bottom bar: unsent count, release the agent, send everything. */
import { Show } from "solid-js";

type Props = {
  count: number;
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
        fallback={
          props.count > 0
            ? `未送信の反応: ${props.count} 件（左ペインの ◆ 項目がまとめて送信されます）`
            : "未送信の反応はありません"
        }
      >
        {(n) => <span class={["notice", n().kind]}>{n().text}</span>}
      </Show>
    </div>
    <div class="submit-actions">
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
        disabled={props.readonly || props.busy || props.count === 0}
        onClick={() => props.onSubmit()}
      >
        まとめて送信 ({props.count})
      </button>
    </div>
  </footer>
);
