/* @refresh reload */
import { render } from "@solidjs/web";
import { BoardPage } from "../pages/board/BoardPage.tsx";
import "./styles.css";

render(() => <BoardPage />, document.getElementById("root")!);
