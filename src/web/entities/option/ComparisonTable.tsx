/**
 * Comparison table of a topic's options. Rows always appear in registration
 * order (never sorted by recommendation). Pressing an option's button chooses
 * it; once the topic is decided, the table only shows which one was taken.
 */
import { For, Show } from "solid-js";
import type { OptionId, OptionItem } from "../../shared/api/types.ts";

type Props = {
  options: readonly OptionItem[];
  /** The option the agent currently recommends. */
  recommended: OptionId | null;
  /** The option of the unsent or delivered decision. */
  selected: OptionId | null;
  decided: boolean;
  disabled: boolean;
  onSelect: (id: OptionId) => void;
};

export const ComparisonTable = (props: Props) => (
  <div class="comp-table-wrap">
    <table class="comp-table">
      <thead>
        <tr>
          <th>案</th>
          <th>概要</th>
          <th>得るもの</th>
          <th>失うもの</th>
          <th>破綻条件</th>
          <th>可逆性</th>
        </tr>
      </thead>
      <tbody>
        <For each={props.options}>
          {(o) => (
            <tr
              data-option={o.id}
              class={{
                "chosen-row": props.selected === o.id,
                "passed-row": props.decided && props.selected !== o.id,
              }}
            >
              <td>
                <span class="opt-id">
                  <button
                    class={["opt-btn", { selected: props.selected === o.id }]}
                    aria-label={`案${o.id}で決定する`}
                    aria-pressed={props.selected === o.id ? "true" : "false"}
                    disabled={props.disabled || props.decided}
                    onClick={() => props.onSelect(o.id)}
                  >
                    案{o.id}
                  </button>
                  <Show when={props.decided && props.selected === o.id}>
                    <span class="decided-mark">決定</span>
                  </Show>
                  <Show when={props.recommended === o.id}>
                    <span class="rec-star">★ AI推奨</span>
                  </Show>
                </span>
              </td>
              <td>{o.label}</td>
              <td data-label="得るもの">{o.gain}</td>
              <td data-label="失うもの">{o.lose}</td>
              <td data-label="破綻条件">{o.break_cond}</td>
              <td data-label="可逆性">
                <span class="rev-tag">{o.reversibility}</span>
              </td>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  </div>
);
