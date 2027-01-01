type KeyInfo = Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "keyCode">;

/**
 * True for Enter without modifiers, except when it confirms an input method
 * conversion (e.g. kana to kanji). Safari ends the composition before that
 * keydown, so `isComposing` is already false there; keyCode is still 229.
 */
export const isPlainEnter = (e: KeyInfo): boolean =>
  e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && e.keyCode !== 229;
