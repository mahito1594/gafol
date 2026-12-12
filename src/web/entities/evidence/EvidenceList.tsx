/** Assumptions / grounds of a topic, coloured by verification level. */
import { For, Show } from "solid-js";
import type { EvidenceItem, EvidenceLevel } from "../../shared/api/types.ts";

const LEVEL_META: Record<EvidenceLevel, { cls: string; label: string }> = {
  primary: { cls: "ep-primary", label: "実測済" },
  docs: { cls: "ep-docs", label: "公式docs" },
  unverified: { cls: "ep-unverified", label: "未確認 ⚠" },
};

export const EvidenceList = (props: { items: readonly EvidenceItem[] }) => (
  <Show when={props.items.length > 0} fallback={<div class="empty-note">前提・根拠は登録されていません</div>}>
    <div class="evidence-list">
      <For each={props.items}>
        {(e) => (
          <div class={["evidence-row", { unverified: e.level === "unverified" }]} data-evidence={e.id}>
            <span class={["ep-tag", LEVEL_META[e.level].cls]}>{LEVEL_META[e.level].label}</span>
            <span class="evidence-text">{e.text}</span>
            <Show when={e.ref}>
              <span class="src-ref">{e.ref}</span>
            </Show>
          </div>
        )}
      </For>
    </div>
  </Show>
);
