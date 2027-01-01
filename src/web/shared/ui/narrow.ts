/** Whether the window has room for only one column, as on a phone. The same width as in styles.css. */
import { createSignal, onSettled, type Accessor } from "solid-js";

export const createNarrow = (): Accessor<boolean> => {
  const query = window.matchMedia("(width < 48rem)");
  const [narrow, setNarrow] = createSignal(query.matches);
  onSettled(() => {
    const update = () => setNarrow(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  });
  return narrow;
};
