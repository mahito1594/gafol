/** Closing confirmation: lists what blocks the gate, or confirms a clean close. */
import { For, Show } from "solid-js";
import { STATUS_META } from "../../entities/topic/status.ts";
import type { GateResult } from "../../shared/api/types.ts";

type Props = {
  gate: GateResult;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onClose: (deferOpen: boolean) => void;
};

export const ClosingModal = (props: Props) => (
  <div
    class="modal-backdrop open"
    onClick={(e) => {
      if (e.target === e.currentTarget) props.onCancel();
    }}
  >
    <div class="modal" role="dialog" aria-modal="true">
      <div class="modal-head">
        <span>{props.gate.passable ? "議論を閉じる" : "クロージング・ゲート（未処理項目あり）"}</span>
        <button class="btn subtle small" onClick={() => props.onCancel()}>
          ✕
        </button>
      </div>
      <div class="modal-body">
        <Show
          when={!props.gate.passable}
          fallback={<p class="modal-lead">閉じるのを妨げる未決論点・未確認前提はありません。このセッションを閉じますか？</p>}
        >
          <p class="modal-lead">未決論点・未確認前提が残っているため確認を求めています。</p>
          <For each={props.gate.open_topics}>
            {(t) => (
              <div class="gate-item">
                <strong>[未決論点] #{t.topic_id}</strong> {t.title}（{STATUS_META[t.status].label}）
              </div>
            )}
          </For>
          <For each={props.gate.unverified_evidence}>
            {(e) => (
              <div class="gate-item">
                <strong>[未確認前提] #{e.topic_id}</strong> {e.text}
              </div>
            )}
          </For>
          <Show when={props.gate.unverified_evidence.length > 0}>
            <p class="modal-note" data-testid="unverified-note">
              未確認前提は未確認のまま残ります。閉じた後も <code>gafol list --unresolved</code> で確認できます。
            </p>
          </Show>
        </Show>
        <Show when={props.error}>
          <p class="notice error">{props.error}</p>
        </Show>
      </div>
      <div class="modal-foot">
        <button class="btn" disabled={props.busy} onClick={() => props.onCancel()}>
          戻って確認する
        </button>
        <Show
          when={!props.gate.passable}
          fallback={
            <button class="btn primary" disabled={props.busy} onClick={() => props.onClose(false)}>
              閉じる
            </button>
          }
        >
          <button class="btn primary" data-testid="defer-close" disabled={props.busy} onClick={() => props.onClose(true)}>
            未決の論点を保留にして閉じる (--defer-open)
          </button>
        </Show>
      </div>
    </div>
  </div>
);
