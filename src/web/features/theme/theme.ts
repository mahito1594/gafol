/** Light/dark theme: persisted in localStorage; defaults to the system setting, else dark. */
import { createEffect, createSignal } from "solid-js";

export type Theme = "light" | "dark";

const KEY = "gafol:theme";

const initialTheme = (): Theme => {
  const saved = localStorage.getItem(KEY);
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
};

export const createTheme = () => {
  const [theme, setTheme] = createSignal<Theme>(initialTheme());
  createEffect(
    () => theme(),
    (t) => {
      document.documentElement.setAttribute("data-theme", t);
    },
  );
  return {
    theme,
    toggle: () => {
      const next: Theme = theme() === "light" ? "dark" : "light";
      localStorage.setItem(KEY, next);
      setTheme(next);
    },
  };
};
