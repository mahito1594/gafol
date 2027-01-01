/** The single screen: one session's board. Owns the live snapshot, selection and drafts. */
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
import { createDraftStore } from "../../features/draft/store.ts";
import { createTheme } from "../../features/theme/theme.ts";
import { api, subscribeBoard } from "../../shared/api/client.ts";
import type { BoardSnapshot, TopicId } from "../../shared/api/types.ts";
import { ClosingModal } from "../../widgets/closing-modal/ClosingModal.tsx";
import { Header } from "../../widgets/header/Header.tsx";
import { MessageDock } from "../../widgets/message-dock/MessageDock.tsx";
import { SubmitBar } from "../../widgets/submit-bar/SubmitBar.tsx";
import { TopicDetail } from "../../widgets/topic-detail/TopicDetail.tsx";
import { TopicTree } from "../../widgets/topic-tree/TopicTree.tsx";

type Notice = { kind: "info" | "error"; text: string };

export const BoardPage = () => {
  const [snapshot, setSnapshot] = createSignal<BoardSnapshot>();
  const [connected, setConnected] = createSignal(false);
  const [selectedId, setSelectedId] = createSignal<TopicId | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [sending, setSending] = createSignal(false);
  const [notice, setNotice] = createSignal<Notice | null>(null);
  const [closing, setClosing] = createSignal<{ error: string | null } | null>(null);
  const theme = createTheme();
  const drafts = createDraftStore(() => snapshot()?.board.session_id);

  const accept = (s: BoardSnapshot) => {
    drafts.hydrate(s.board.session_id);
    setSnapshot(s);
  };

  onSettled(() => subscribeBoard(accept, setConnected));

  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const flash = (n: Notice) => {
    clearTimeout(noticeTimer);
    setNotice(n);
    noticeTimer = setTimeout(() => setNotice(null), n.kind === "error" ? 8000 : 4000);
  };

  const board = () => snapshot()?.board;
  const readonly = () => board()?.state === "closed";
  const topic = createMemo(() => {
    const topics = board()?.topics ?? [];
    return topics.find((t) => t.id === selectedId()) ?? topics[0];
  });
  const parent = () => {
    const t = topic();
    return t?.parent_id ? board()?.topics.find((x) => x.id === t.parent_id) : undefined;
  };

  const submit = async () => {
    const b = board();
    if (!b) return;
    const sent = drafts.drafts();
    // Sending a "decide" without an option would make the server reject the
    // whole batch; point the human at the topic instead.
    const incomplete = incompleteTopics(sent, b);
    if (incomplete.length > 0) {
      setSelectedId(incomplete[0]!);
      flash({ kind: "error", text: `案を選んでください: ${incomplete.map((id) => `#${id}`).join(", ")}` });
      return;
    }
    // Neither the old text nor an unsaved edit is clearly what should be sent.
    const editing = editingTopics(sent, b);
    if (editing.length > 0) {
      setSelectedId(editing[0]!);
      // Focusing scrolls to the edit. By the next frame the selected topic is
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
            onToggleTheme={theme.toggle}
            onClose={() => setClosing({ error: null })}
          />
          <div class="main">
            <TopicTree
              topics={s().board.topics}
              selectedId={topic()?.id ?? null}
              drafts={drafts.drafts()}
              onSelect={setSelectedId}
            />
            <main class="detail-pane">
              <Show
                when={topic()}
                fallback={
                  <div class="detail-scroll empty-board">
                    エージェントが論点を登録するとここに表示されます（`gafol topic upsert`）。
                  </div>
                }
              >
                {(t) => {
                  const draft = () => drafts.get(t().id);
                  const update = (f: (d: TopicDraft) => TopicDraft) => drafts.update(t().id, f);
                  return (
                    <>
                      <TopicDetail
                        topic={t()}
                        parent={parent()}
                        choice={activeChoice(draft(), t())}
                        needsOption={needsOption(draft(), t())}
                        questions={draft().questions}
                        readonly={readonly()}
                        sending={sending()}
                        theme={theme.theme()}
                        onJump={setSelectedId}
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
                        onText={(text) => update((d) => typeText(d, text))}
                        onAdd={() => update(addQuestion)}
                      />
                    </>
                  );
                }}
              </Show>
            </main>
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
