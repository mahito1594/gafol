/** Text area as tall as its text, up to a maximum; beyond that it scrolls inside. */
import type { Ref } from "solid-js";

type Props = {
  value: string;
  /** Lines shown even when there is less text. */
  rows: number;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  testId?: string;
  ref?: Ref<HTMLTextAreaElement>;
  onInput: (text: string) => void;
  onKeyDown: (e: KeyboardEvent) => void;
};

/** The stylesheet lays out a hidden copy of `data-value` behind the text area; the copy sets the height. */
export const GrowingTextarea = (props: Props) => (
  <div class="growing" data-value={props.value}>
    <textarea
      ref={props.ref}
      class="comment-input"
      data-testid={props.testId}
      rows={props.rows}
      aria-label={props.label}
      placeholder={props.placeholder}
      disabled={props.disabled}
      value={props.value}
      onInput={(e) => props.onInput(e.currentTarget.value)}
      onKeyDown={(e) => props.onKeyDown(e)}
    />
  </div>
);
