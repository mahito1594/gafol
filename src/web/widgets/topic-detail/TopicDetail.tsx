/** One opened topic (scrollable): everything needed to judge one topic. */
import { createEffect, createMemo, Show } from "solid-js";
import { EvidenceList } from "../../entities/evidence/EvidenceList.tsx";
import { STATUS_META } from "../../entities/topic/status.ts";
import type { Choice, Question, StatusAction } from "../../features/draft/model.ts";
import type { OptionId, Topic, TopicId } from "../../shared/api/types.ts";
import { MermaidDiagram } from "../../shared/ui/MermaidDiagram.tsx";
import { TopicChoice } from "./TopicChoice.tsx";
import { TopicThread } from "./TopicThread.tsx";

type Props = {
  topic: Topic;
  parent: Topic | undefined;
  choice: Choice | null;
  needsOption: boolean;
  /** Unsent questions, shown at the end of the thread. */
  questions: readonly Question[];
  readonly: boolean;
  narrow: boolean;
  /** A submission is under way: what it contains must not change. */
  sending: boolean;
  theme: "light" | "dark";
  onJump: (id: TopicId) => void;
  onChoose: (action: StatusAction, option: OptionId | null) => void;
  onReason: (text: string) => void;
  onWithdraw: () => void;
  onEditQuestion: (id: number, text?: string) => void;
  onSaveEdit: (id: number) => void;
  onCancelEdit: (id: number) => void;
  onRemoveQuestion: (id: number) => void;
};

export const TopicDetail = (props: Props) => {
  let scroller!: HTMLDivElement;
  // Each topic starts at the top; the input below stays where it is. Effects
  // rerun for every snapshot, and the memo keeps an unchanged id from scrolling.
  const topicId = createMemo(() => props.topic.id);
  createEffect(
    () => topicId(),
    () => {
      scroller.scrollTop = 0;
    },
  );
  // Adding a question scrolls to it, like a chat.
  const lastQuestion = createMemo(() => props.questions.at(-1)?.id ?? 0);
  let seen: { topic: TopicId; last: number } | undefined;
  createEffect(
    () => ({ topic: topicId(), last: lastQuestion() }),
    (now) => {
      if (seen?.topic === now.topic && now.last > seen.last) scroller.scrollTop = scroller.scrollHeight;
      seen = now;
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
                  <button
                    type="button"
                    class="link-btn"
                    data-testid="jump-parent"
                    onClick={() => props.onJump(p().id)}
                  >
                    ↑ 親 #{p().id} {p().title}
                  </button>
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

      <div class="section">
        <div class="section-title">
          <span>前提・根拠</span>
        </div>
        <EvidenceList items={props.topic.evidence} />
      </div>

      <TopicChoice
        topic={props.topic}
        choice={props.choice}
        needsOption={props.needsOption}
        readonly={props.readonly}
        sending={props.sending}
        onChoose={props.onChoose}
        onReason={props.onReason}
        onWithdraw={props.onWithdraw}
      />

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

      <Show when={props.topic.thread.length > 0 || props.questions.length > 0}>
        <TopicThread
          entries={props.topic.thread}
          questions={props.questions}
          readonly={props.readonly}
          narrow={props.narrow}
          sending={props.sending}
          theme={props.theme}
          onEdit={props.onEditQuestion}
          onSave={props.onSaveEdit}
          onCancel={props.onCancelEdit}
          onRemove={props.onRemoveQuestion}
        />
      </Show>
    </div>
  );
};
