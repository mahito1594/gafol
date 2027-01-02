# UI design rules

What holds now for the Web UI, across screens. Update a rule here when it
changes; the history is in git and in the issues.

## Screens

- The board comes first. Its columns follow whose turn it is, not the internal
  status: あなたの番, エージェントの番, 保留, 完了. The rule is `turnOf` in
  `src/web/entities/topic/turn.ts`.
- A topic opens on the whole screen, and the way to the next topic leads over
  the board. The comparison table and the conversation need the full width.
- The bar with 返答を送信 is at the bottom of both screens.

Rejected: a topic as a panel over the board, a list of topics beside the open
topic, one column per status, and moving cards by dragging. Deciding needs an
option, so dropping a card in a column could not say what was decided.

## Deciding and asking

Deciding and talking happen in different places, and nothing reaches the agent
until the human sends everything together.

- **Decide at the comparison table.** Pressing an option makes an unsent
  decision at once and opens an optional reason right below the table. Another
  option replaces it. There is no step to confirm it.
- **Ask in the input at the bottom.** It is for questions and remarks only. It
  adds the text to the end of the conversation as unsent.
- **返答を送信 sends everything unsent, of all topics.** Text still in the
  input is not sent; it stays there, and a hint next to the button says so.
- Unsent questions are edited in place. An open edit stops the sending.
- Once a decision was sent, the table only shows it, and the conversation goes
  on. Overturning a sent decision is out of scope for now.

Rejected: sending with Enter at once, confirming a decision with Enter, and
adding the decision to the conversation when an option is pressed.

## Text and color

Sizes and contrast follow the Digital Agency Design System
([typography](https://design.digital.go.jp/dads/foundations/typography/),
[color](https://design.digital.go.jp/dads/foundations/color/accessibility/)).
The values are the variables at the top of `src/web/app/styles.css`; use them
instead of new sizes or colors.

- Body text and controls are 16px. The minimum is 14px, for supplementary text
  only: badges, ids, times, source references, counts. Sizes are in rem, so
  they follow the browser's setting.
- The line height is 1.7 for the conversation and the topic's summary, and 1.5
  for the comparison table.
- Contrast is at least 4.5:1 for text of any size, and 3:1 for the borders of
  controls and for the focus ring. Disabled buttons are exempt.
- An option that was not chosen gets a dimmer text color, not transparency,
  which would lower the contrast.
- Diagrams draw their text at 16px as well.

## Narrow windows

Below 48rem (768px) a screen is laid out for a phone. The width is written in
both `src/web/app/styles.css` and `src/web/shared/ui/narrow.ts`.

- Tabs replace the columns. Every tab always shows its count, and a dot when
  one of its topics has a new reply.
- Each option of the comparison table becomes a card.
- The input has an 追加 button, and Enter breaks the line, because a phone's
  keyboard has no Shift+Enter. On wider windows Enter adds the question and
  Shift+Enter breaks the line; there is no button. Editing an unsent question
  follows the same rule.
- Controls are at least 44px high.

Rejected: stacking the columns in one scroll. With more topics it becomes the
long list that the board replaced.
