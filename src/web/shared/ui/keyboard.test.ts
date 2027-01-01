import { describe, expect, it } from "vitest";
import { isPlainEnter, isPlainEscape } from "./keyboard.ts";

const enter = {
  key: "Enter",
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  isComposing: false,
  keyCode: 13,
};

describe("isPlainEnter", () => {
  it("accepts Enter but not Shift+Enter or other keys", () => {
    expect(isPlainEnter(enter)).toBe(true);
    expect(isPlainEnter({ ...enter, shiftKey: true })).toBe(false);
    expect(isPlainEnter({ ...enter, key: "a", keyCode: 65 })).toBe(false);
  });

  it("ignores the Enter that confirms a conversion, also as Safari reports it", () => {
    expect(isPlainEnter({ ...enter, isComposing: true, keyCode: 229 })).toBe(false);
    expect(isPlainEnter({ ...enter, keyCode: 229 })).toBe(false);
  });
});

describe("isPlainEscape", () => {
  const escape = { ...enter, key: "Escape", keyCode: 27 };

  it("accepts Escape but not other keys", () => {
    expect(isPlainEscape(escape)).toBe(true);
    expect(isPlainEscape(enter)).toBe(false);
  });

  it("ignores the Escape that cancels a conversion", () => {
    expect(isPlainEscape({ ...escape, isComposing: true })).toBe(false);
    expect(isPlainEscape({ ...escape, keyCode: 229 })).toBe(false);
  });
});
