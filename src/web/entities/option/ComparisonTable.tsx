/**
 * Comparison table of a topic's options. Rows always appear in registration
 * order (never sorted by recommendation); clicking a row selects that option.
 */
import { For } from "solid-js";
import type { OptionId, OptionItem } from "../../shared/api/types.ts";

type Props = {
  options: readonly OptionItem[];
  selected: OptionId | null;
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
              class={{ "chosen-row": props.selected === o.id, disabled: props.disabled }}
              onClick={() => {
                if (!props.disabled) props.onSelect(o.id);
              }}
            >
              <td>
                <span class="opt-id">
                  {o.id}
                  {o.recommended ? <span class="rec-star">★ AI推奨</span> : null}
                </span>
              </td>
              <td>{o.label}</td>
              <td>{o.gain}</td>
              <td>{o.lose}</td>
              <td>{o.break_cond}</td>
              <td>
                <span class="rev-tag">{o.reversibility}</span>
              </td>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  </div>
);
