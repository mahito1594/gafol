/**
 * Message input, fixed at the bottom of the right pane. Enter adds the text
 * to the topic's thread as an unsent question; it never sends anything to
 * the agent. Decisions are made at the comparison table instead. On a narrow
 * window a button adds the text and Enter breaks the line, because a phone's
 * keyboard has no Shift+Enter.
 */
import { Show } from "solid-js";
import { GrowingTextarea } from "../../shared/ui/GrowingTextarea.tsx";
import { isPlainEnter } from "../../shared/ui/keyboard.ts";

type Props = {
  text: string;
  readonly: boolean;
  narrow: boolean;
  onText: (text: string) => void;
  onAdd: () => void;
};

export const MessageDock = (props: Props) => {
  let input: HTMLTextAreaElement | undefined;
  return (
    <div class={["message-dock", { readonly: props.readonly }]}>
      <GrowingTextarea
        ref={(el) => (input = el)}
        testId="message-input"
        rows={1}
        label="この論点への質問や補足"
        disabled={props.readonly}
        placeholder={
          props.readonly
            ? "クローズ済みのセッションです"
            : `質問や補足を書く${props.narrow ? "" : "。Enter で追加、Shift+Enter で改行"}`
        }
        value={props.text}
        onInput={(text) => props.onText(text)}
        onKeyDown={(e) => {
          if (props.narrow || !isPlainEnter(e)) return;
          e.preventDefault();
          props.onAdd();
        }}
      />
      <Show when={props.narrow && !props.readonly}>
        <button
          type="button"
          class="btn"
          data-testid="message-add"
          disabled={props.text.trim() === ""}
          onClick={() => {
            props.onAdd();
            // The next question can follow at once, and the phone's keyboard stays open.
            input?.focus();
          }}
        >
          追加
        </button>
      </Show>
    </div>
  );
};
