/** Right pane (scrollable): everything needed to judge one topic. */
import { createEffect, For, Show } from "solid-js";
import { EvidenceList } from "../../entities/evidence/EvidenceList.tsx";
import { ComparisonTable } from "../../entities/option/ComparisonTable.tsx";
import { STATUS_META } from "../../entities/topic/status.ts";
import { ACTION_LABELS } from "../../features/draft/model.ts";
import type { OptionId, Topic, TopicId } from "../../shared/api/types.ts";
import { MermaidDiagram } from "../../shared/ui/MermaidDiagram.tsx";

type Props = {
  topic: Topic;
  parent: Topic | undefined;
  selectedOption: OptionId | null;
  readonly: boolean;
  theme: "light" | "dark";
  onSelectOption: (id: OptionId) => void;
  onJump: (id: TopicId) => void;
};

const RECENT_RESPONSES = 3;

export const TopicDetail = (props: Props) => {
  let scroller!: HTMLDivElement;
  // Each topic starts at the top; the dock below stays where it is.
  createEffect(
    () => props.topic.id,
    () => {
      scroller.scrollTop = 0;
    },
  );
  return (
    <div class="detail-scroll" ref={scroller}>
      <div class="detail-header">
        <div class="detail-title-group">
          <div class="breadcrumb">
            <span>#{props.topic.id}</span>
            <Show when={props.parent}>
              {(p) => (
                <>
                  <span>/</span>
                  <a data-testid="jump-parent" onClick={() => props.onJump(p().id)}>
                    ↑ 親 #{p().id} {p().title}
                  </a>
                </>
              )}
            </Show>
          </div>
          <h2>{props.topic.title}</h2>
          <Show when={props.topic.summary}>
            <div class="topic-summary">{props.topic.summary}</div>
          </Show>
        </div>
        <span class={["status-pill", STATUS_META[props.topic.status].cls]} data-testid="status-pill">
          {STATUS_META[props.topic.status].icon} {STATUS_META[props.topic.status].label}
          {props.topic.status === "decided" && props.topic.decided_option ? ` (案${props.topic.decided_option}・${props.topic.actor})` : ` (${props.topic.actor})`}
        </span>
      </div>

      <Show when={props.topic.status === "decided"}>
        <div class="section">
          <div class="evidence-row decided-banner">
            <span class="ep-tag ep-primary">
              {props.topic.decided_option ? `確定: 案 ${props.topic.decided_option}` : "確定"}
            </span>
            <span>{props.topic.decided_reason ?? ""}</span>
          </div>
        </div>
      </Show>

      <Show when={props.topic.responses.length > 0}>
        <div class="section">
          <div class="section-title">
            <span>直近の反応</span>
            <span class="section-hint">全 {props.topic.responses.length} 件</span>
          </div>
          <div class="response-list">
            <For each={props.topic.responses.slice(-RECENT_RESPONSES).reverse()}>
              {(r) => (
                <div class="response-row">
                  <span class="mini-badge">{ACTION_LABELS[r.action]}{r.chosen_option ? `:${r.chosen_option}` : ""}</span>
                  <span class="response-comment">{r.comment ?? ""}</span>
                  <span class="src-ref">{new Date(r.timestamp).toLocaleString()}</span>
                </div>
              )}
            </For>
          </div>
        </div>
      </Show>

      <div class="section">
        <div class="section-title">
          <span>前提・根拠</span>
        </div>
        <EvidenceList items={props.topic.evidence} />
      </div>

      <Show when={props.topic.options.length > 0}>
        <div class="section">
          <div class="section-title">
            <span>比較表（ID・並び順固定）</span>
            <span class="section-hint">行クリックで選択肢を選択</span>
          </div>
          <ComparisonTable
            options={props.topic.options}
            selected={props.selectedOption}
            disabled={props.readonly}
            onSelect={props.onSelectOption}
          />
        </div>
      </Show>

      <Show when={props.topic.mermaid}>
        {(source) => (
          <div class="section">
            <div class="section-title">
              <span>図</span>
              <span class="section-hint">Mermaid</span>
            </div>
            <MermaidDiagram source={source()} theme={props.theme} />
          </div>
        )}
      </Show>
    </div>
  );
};
