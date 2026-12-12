/** Fixed top bar: session identity, agent state, counters, theme and close. */
import { Match, Switch } from "solid-js";
import type { BoardSnapshot } from "../../shared/api/types.ts";

type Props = {
  snapshot: BoardSnapshot;
  connected: boolean;
  onToggleTheme: () => void;
  onClose: () => void;
};

export const Header = (props: Props) => (
  <header class="header">
    <div class="header-left">
      <span class="repo-badge" title={props.snapshot.board.repo_slug}>
        {props.snapshot.board.repo_name}
      </span>
      <span class="session-title">{props.snapshot.board.title}</span>
      <Switch>
        <Match when={props.snapshot.board.state === "closed"}>
          <span class="agent-status closed" data-testid="agent-status">Closed</span>
        </Match>
        <Match when={!props.connected}>
          <span class="agent-status offline" data-testid="agent-status">Offline</span>
        </Match>
        <Match when={props.snapshot.agent_waiting}>
          <span class="agent-status waiting" data-testid="agent-status">
            <span class="dot-pulse" />
            Agent waiting
          </span>
        </Match>
        <Match when={true}>
          <span class="agent-status live" data-testid="agent-status">Live</span>
        </Match>
      </Switch>
    </div>
    <div class="header-right">
      <span class="stat-pill" data-testid="open-count">Open: {props.snapshot.open_count}</span>
      <span class={["stat-pill", { warn: props.snapshot.unverified_count > 0 }]} data-testid="unverified-count">
        未確認前提: {props.snapshot.unverified_count}
      </span>
      <button class="btn subtle" title="ライト/ダーク切替" onClick={() => props.onToggleTheme()}>
        ☀ / ☾
      </button>
      <button class="btn" disabled={props.snapshot.board.state === "closed"} onClick={() => props.onClose()}>
        議論を閉じる
      </button>
    </div>
  </header>
);
