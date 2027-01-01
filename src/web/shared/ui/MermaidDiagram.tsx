/**
 * Client-side Mermaid rendering. Mermaid is bundled (no CDN) and loaded on
 * first use. A syntax error shows the message and the raw source instead of
 * breaking the page; a theme change re-renders the diagram.
 */
import { createEffect, createSignal, Show } from "solid-js";

type Props = { source: string; theme: "light" | "dark" };

let counter = 0;
let mermaidPromise: Promise<typeof import("mermaid").default> | undefined;
const loadMermaid = () => (mermaidPromise ??= import("mermaid").then((m) => m.default));

export const MermaidDiagram = (props: Props) => {
  let host!: HTMLDivElement;
  const [error, setError] = createSignal<string | null>(null);

  createEffect(
    () => ({ source: props.source, theme: props.theme }),
    ({ source, theme }) => {
      let cancelled = false;
      const id = `gafol-mermaid-${++counter}`;
      void (async () => {
        try {
          const mermaid = await loadMermaid();
          mermaid.initialize({
            startOnLoad: false,
            theme: theme === "dark" ? "dark" : "default",
            securityLevel: "strict",
            suppressErrorRendering: true,
            // The themes draw at 14px; the page's body text is 16px.
            themeVariables: { fontSize: "16px" },
          });
          const { svg, bindFunctions } = await mermaid.render(id, source);
          if (cancelled) return;
          host.innerHTML = svg;
          bindFunctions?.(host);
          setError(null);
        } catch (e) {
          if (cancelled) return;
          host.innerHTML = "";
          setError(e instanceof Error ? e.message : String(e));
        }
      })();
      return () => {
        cancelled = true;
      };
    },
  );

  return (
    <div class="diagram-box">
      <div class="mermaid-host" ref={host} />
      <Show when={error()}>
        {(message) => (
          <div class="diagram-error">
            <div class="diagram-error-title">Mermaid の描画に失敗しました</div>
            <div class="diagram-error-message">{message()}</div>
            <pre class="payload">{props.source}</pre>
          </div>
        )}
      </Show>
    </div>
  );
};
