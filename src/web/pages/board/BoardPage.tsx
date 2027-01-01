/** One session: the board, or one topic opened from it. Owns the live snapshot, the open topic and drafts. */
import { createMemo, createSignal, onSettled, Show } from "solid-js";
import {
  activeChoice,
  addQuestion,
  cancelEdit,
  choose,
  editingTopics,
  editQuestion,
  incompleteTopics,
  needsOption,
  removeQuestion,
  saveEdit,
  summarize,
  toResponses,
  typeReason,
  typeText,
  withdrawChoice,
  type TopicDraft,
} from "../../features/draft/model.ts";
import type { Turn } from "../../entities/topic/turn.ts";
import { createDraftStore } from "../../features/draft/store.ts";
import { createSeenStore } from "../../features/seen/store.ts";
import { createTheme } from "../../features/theme/theme.ts";
import { api, subscribeBoard } from "../../shared/api/client.ts";
import type { BoardSnapshot, TopicId } from "../../shared/api/types.ts";
import { createNarrow } from "../../shared/ui/narrow.ts";
import { ClosingModal } from "../../widgets/closing-modal/ClosingModal.tsx";
import { Header } from "../../widgets/header/Header.tsx";
import { MessageDock } from "../../widgets/message-dock/MessageDock.tsx";
import { SubmitBar } from "../../widgets/submit-bar/SubmitBar.tsx";
import { TopicBoard } from "../../widgets/topic-board/TopicBoard.tsx";
import { TopicDetail } from "../../widgets/topic-detail/TopicDetail.tsx";

type Notice = { kind: "info" | "error"; text: string };

export const BoardPage = () => {
  const [snapshot, setSnapshot] = createSignal<BoardSnapshot>();
  const [connected, setConnected] = createSignal(false);
  /** The topic on screen; null shows the board. */
  const [openId, setOpenId] = createSignal<TopicId | null>(null);
  /** The column on screen where there is room for only one. */
  const [tab, setTab] = createSignal<Turn>("you");
  const narrow = createNarrow((change) => keepFocus(change));
  const [busy, setBusy] = createSignal(false);
  const [sending, setSending] = createSignal(false);
  const [notice, setNotice] = createSignal<Notice | null>(null);
  const [closing, setClosing] = createSignal<{ error: string | null } | null>(null);
  const theme = createTheme();
  const drafts = createDraftStore(() => snapshot()?.board.session_id);
  const seen = createSeenStore();

  const accept = (s: BoardSnapshot) => {
    drafts.hydrate(s.board.session_id);
    seen.hydrate(s.board.session_id);
    keepFocus(() => setSnapshot(s));
    markOpenSeen(s);
  };
  /**
   * Put the keyboard focus back if the change replaces the element that has it:
   * a card in another column is a new element, and so are the card, the tab and
   * the way back when the window becomes narrow or wide.
   */
  const keepFocus = (change: () => void) => {
    const focused = document.activeElement;
    const card = focused?.closest<HTMLElement>(".card")?.dataset.topic;
    const column = focused?.closest<HTMLElement>(".tab")?.dataset.tab;
    const back = focused?.id === "back-to-board";
    change();
    if (card === undefined && column === undefined && !back) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      if (card !== undefined) focusCard(card);
      else if (back) document.getElementById("back-to-board")?.focus();
      else document.querySelector<HTMLElement>(`.column[data-column="${column}"] .card`)?.focus();
    });
  };
  /** The card, or the open tab if the card is in a column that is not on screen. */
  const focusCard = (id: string) =>
    (
      document.querySelector<HTMLElement>(`.card[data-topic="${id}"]`) ??
      document.querySelector<HTMLElement>(".tab[aria-current]")
    )?.focus();
  /** A reply that arrives while the tab is in the background is not seen until the human comes back. */
  const markOpenSeen = (s: BoardSnapshot | undefined) => {
    if (document.visibilityState !== "visible") return;
    const open = s?.board.topics.find((t) => t.id === openId());
    if (open) seen.mark(open);
  };

  onSettled(() => subscribeBoard(accept, setConnected));
  onSettled(() => seen.followOtherTabs());
  onSettled(() => {
    const onVisible = () => markOpenSeen(snapshot());
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  });

  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const flash = (n: Notice) => {
    clearTimeout(noticeTimer);
    setNotice(n);
    noticeTimer = setTimeout(() => setNotice(null), n.kind === "error" ? 8000 : 4000);
  };

  const board = () => snapshot()?.board;
  const readonly = () => board()?.state === "closed";
  const topic = createMemo(() => board()?.topics.find((t) => t.id === openId()));
  const parent = () => {
    const t = topic();
    return t?.parent_id ? board()?.topics.find((x) => x.id === t.parent_id) : undefined;
  };

  // Board and topic replace each other, which would drop the keyboard focus:
  // it goes to the way back, and from there to the card that was opened. The
  // same holds for the link from a topic to its parent.
  const openTopic = (id: TopicId) => {
    const moved = openId() !== id;
    setOpenId(id);
    const t = board()?.topics.find((x) => x.id === id);
    if (t) seen.mark(t);
    if (moved) requestAnimationFrame(() => document.getElementById("back-to-board")?.focus());
  };
  const backToBoard = () => {
    const id = openId();
    setOpenId(null);
    if (id !== null) requestAnimationFrame(() => focusCard(id));
  };

  const submit = async () => {
    const b = board();
    if (!b) return;
    const sent = drafts.drafts();
    // Sending a "decide" without an option would make the server reject the
    // whole batch; point the human at the topic instead.
    const incomplete = incompleteTopics(sent, b);
    if (incomplete.length > 0) {
      openTopic(incomplete[0]!);
      // Focusing scrolls to the comparison table, by the next frame as below.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(".opt-btn:enabled")?.focus());
      flash({ kind: "error", text: `案を選んでください: ${incomplete.map((id) => `#${id}`).join(", ")}` });
      return;
    }
    // Neither the old text nor an unsaved edit is clearly what should be sent.
    const editing = editingTopics(sent, b);
    if (editing.length > 0) {
      openTopic(editing[0]!);
      // Focusing scrolls to the edit. By the next frame the topic is
      // shown and has been scrolled to its top.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(".thread-entry.editing textarea")?.focus());
      flash({
        kind: "error",
        text: `編集中の質問を保存するかキャンセルしてください: ${editing.map((id) => `#${id}`).join(", ")}`,
      });
      return;
    }
    const responses = toResponses(sent, b);
    if (responses.length === 0) return;
    setBusy(true);
    setSending(true);
    const r = await api.submit(responses);
    setBusy(false);
    setSending(false);
    if (r.ok) {
      drafts.clearSent(sent);
      accept(r.value);
      flash({ kind: "info", text: `${responses.length} 件を送信しました` });
    } else {
      flash({ kind: "error", text: `送信に失敗しました: ${r.error.message}` });
    }
  };

  const release = async () => {
    setBusy(true);
    const r = await api.release();
    setBusy(false);
    if (r.ok) {
      accept(r.value);
      flash({ kind: "info", text: "待機を解除しました（未送信の返答は保持されています）" });
    } else {
      flash({ kind: "error", text: `待機解除に失敗しました: ${r.error.message}` });
    }
  };

  const closeSession = async (deferOpen: boolean) => {
    setBusy(true);
    const r = await api.close(deferOpen);
    setBusy(false);
    if (r.ok) {
      setClosing(null);
      accept(r.value);
      flash({ kind: "info", text: "セッションを閉じました" });
    } else {
      // A 409 means the board changed underneath (e.g. the agent added a topic);
      // the modal already shows the live gate, so only explain why nothing happened.
      setClosing({ error: r.gate ? "未処理項目が更新されました。内容を確認してください。" : r.error.message });
    }
  };

  return (
    <Show when={snapshot()} fallback={<div class="loading">接続中…</div>}>
      {(s) => (
        <div class="app">
          <Header
            snapshot={s()}
            connected={connected()}
            onBack={narrow() && topic() ? backToBoard : null}
            onToggleTheme={theme.toggle}
            onClose={() => setClosing({ error: null })}
          />
          <div class="main">
            <Show
              when={topic()}
              fallback={
                <Show
                  when={s().board.topics.length > 0}
                  fallback={
                    <main class="empty-board">
                      エージェントが論点を登録するとここに表示されます（`gafol topic upsert`）。
                    </main>
                  }
                >
                  <TopicBoard
                    topics={s().board.topics}
                    drafts={drafts.drafts()}
                    hasNewReply={seen.hasNewReply}
                    tab={narrow() ? tab() : null}
                    onTab={setTab}
                    onOpen={openTopic}
                  />
                </Show>
              }
            >
              {(t) => {
                const draft = () => drafts.get(t().id);
                const update = (f: (d: TopicDraft) => TopicDraft) => drafts.update(t().id, f);
                return (
                  <main class="detail-pane">
                    <Show when={!narrow()}>
                      <div class="detail-nav">
                        <button type="button" class="btn" id="back-to-board" onClick={backToBoard}>
                          ← ボードに戻る
                        </button>
                      </div>
                    </Show>
                    <TopicDetail
                      topic={t()}
                      parent={parent()}
                      choice={activeChoice(draft(), t())}
                      needsOption={needsOption(draft(), t())}
                      questions={draft().questions}
                      readonly={readonly()}
                      narrow={narrow()}
                      sending={sending()}
                      theme={theme.theme()}
                      onJump={openTopic}
                      onChoose={(action, option) => update((d) => choose(d, action, option))}
                      onReason={(text) => update((d) => typeReason(d, text))}
                      onWithdraw={() => update(withdrawChoice)}
                      onEditQuestion={(id, text) => update((d) => editQuestion(d, id, text))}
                      onSaveEdit={(id) => update((d) => saveEdit(d, id))}
                      onCancelEdit={(id) => update((d) => cancelEdit(d, id))}
                      onRemoveQuestion={(id) => update((d) => removeQuestion(d, id))}
                    />
                    <MessageDock
                      text={draft().text}
                      readonly={readonly()}
                      narrow={narrow()}
                      onText={(text) => update((d) => typeText(d, text))}
                      onAdd={() => update(addQuestion)}
                    />
                  </main>
                );
              }}
            </Show>
          </div>
          <SubmitBar
            unsent={summarize(drafts.drafts(), s().board)}
            readonly={readonly()}
            agentWaiting={s().agent_waiting}
            busy={busy()}
            notice={notice()}
            onRelease={() => void release()}
            onSubmit={() => void submit()}
          />
          <Show when={closing()}>
            {(c) => (
              <ClosingModal
                gate={s().gate}
                busy={busy()}
                error={c().error}
                onCancel={() => setClosing(null)}
                onClose={(deferOpen) => void closeSession(deferOpen)}
              />
            )}
          </Show>
        </div>
      )}
    </Show>
  );
};
