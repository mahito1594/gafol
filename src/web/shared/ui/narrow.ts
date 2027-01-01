/** Whether the window has room for only one column, as on a phone. The same width as in styles.css. */
import { createSignal, onSettled, type Accessor } from "solid-js";

/** `around` runs the switch, so that the caller can act before and after it. */
export const createNarrow = (around: (change: () => void) => void): Accessor<boolean> => {
  const query = window.matchMedia("(width < 48rem)");
  const [narrow, setNarrow] = createSignal(query.matches);
  onSettled(() => {
    const update = () => around(() => setNarrow(query.matches));
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  });
  return narrow;
};
