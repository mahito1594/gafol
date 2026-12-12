/**
 * BoardHub: the server's live view of one session.
 *
 * It recomputes the snapshot when the session directory changes (events.jsonl
 * or waiter.json, via fs.watch with a short debounce) and on a slow poll —
 * the poll is what notices a waiting agent process that died without
 * removing waiter.json. Subscribers receive a snapshot only when it changed.
 */
import { watch, type FSWatcher } from "node:fs";
import { snapshotOf, type BoardSnapshot } from "../features/session/summary.ts";
import { agentWaiting } from "../features/waiting/files.ts";
import { readLog } from "../store/event-log.ts";
import type { SessionPaths } from "../store/paths.ts";

export type Listener = (snapshot: BoardSnapshot) => void;

export type BoardHub = {
  readonly current: () => BoardSnapshot;
  /** Recompute now and notify subscribers if anything changed. */
  readonly refresh: () => BoardSnapshot;
  readonly subscribe: (listener: Listener) => () => void;
  readonly start: () => void;
  readonly stop: () => void;
};

export type HubOptions = { readonly debounceMs?: number; readonly pollMs?: number };

const load = (paths: SessionPaths): BoardSnapshot => {
  const board = readLog(paths).projection.board;
  if (!board) throw new Error(`no session found in ${paths.events}`);
  return snapshotOf(board, agentWaiting(paths));
};

export const createBoardHub = (paths: SessionPaths, opts: HubOptions = {}): BoardHub => {
  const debounceMs = opts.debounceMs ?? 50;
  const pollMs = opts.pollMs ?? 500;
  const listeners = new Set<Listener>();
  let snapshot = load(paths);
  let serialized = JSON.stringify(snapshot);
  let watcher: FSWatcher | undefined;
  let poll: NodeJS.Timeout | undefined;
  let debounce: NodeJS.Timeout | undefined;

  const refresh = (): BoardSnapshot => {
    const next = load(paths);
    const text = JSON.stringify(next);
    if (text !== serialized) {
      snapshot = next;
      serialized = text;
      for (const l of listeners) l(snapshot);
    }
    return snapshot;
  };

  // Background refreshes must never crash the server: a log that is briefly
  // unreadable or empty (e.g. an editor truncating it while saving) keeps the
  // last good snapshot until the next change.
  const refreshQuietly = () => {
    try {
      refresh();
    } catch {
      // Keep the last good snapshot.
    }
  };

  const schedule = () => {
    clearTimeout(debounce);
    debounce = setTimeout(refreshQuietly, debounceMs);
  };

  return {
    current: () => snapshot,
    refresh,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: () => {
      try {
        watcher = watch(paths.dir, (_type, file) => {
          if (file === null || file === "events.jsonl" || file === "waiter.json") schedule();
        });
        // Without fs.watch the poll below still picks up every change, only later.
        watcher.on("error", () => watcher?.close());
      } catch {
        watcher = undefined;
      }
      poll = setInterval(refreshQuietly, pollMs);
    },
    stop: () => {
      watcher?.close();
      clearInterval(poll);
      clearTimeout(debounce);
      listeners.clear();
    },
  };
};
