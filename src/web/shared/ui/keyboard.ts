type KeyInfo = Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "keyCode">;

/**
 * True for the key without modifiers, except when it belongs to an input
 * method conversion (e.g. kana to kanji). Safari ends the composition before
 * that keydown, so `isComposing` is already false there; keyCode is still 229.
 */
const isPlain = (key: string, e: KeyInfo): boolean =>
  e.key === key && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && e.keyCode !== 229;

/** Enter, unless it confirms a conversion. */
export const isPlainEnter = (e: KeyInfo): boolean => isPlain("Enter", e);

/** Escape, unless it cancels a conversion. */
export const isPlainEscape = (e: KeyInfo): boolean => isPlain("Escape", e);
