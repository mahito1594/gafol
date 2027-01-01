/**
 * Message input, fixed at the bottom of the right pane. Enter adds the text
 * to the topic's thread as an unsent question; it never sends anything to
 * the agent. Decisions are made at the comparison table instead.
 */
import { GrowingTextarea } from "../../shared/ui/GrowingTextarea.tsx";
import { isPlainEnter } from "../../shared/ui/keyboard.ts";

type Props = {
  text: string;
  readonly: boolean;
  /** No room for the keys in the placeholder. */
  narrow: boolean;
  onText: (text: string) => void;
  onAdd: () => void;
};

export const MessageDock = (props: Props) => (
  <div class={["message-dock", { readonly: props.readonly }]}>
    <GrowingTextarea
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
        if (!isPlainEnter(e)) return;
        e.preventDefault();
        props.onAdd();
      }}
    />
  </div>
);
