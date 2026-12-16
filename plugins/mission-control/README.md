# Mission Control

A board of every agent chat in every open project. Each card is one chat and shows:

- the **chat** it is (title, agent and model),
- the **project** (and branch) it works in, and the environment for a remote project,
- what it is **doing right now**: a pending approval or question, the tool that is running, or its last words,
- what it has **used**: tokens, the cost when the agent's CLI reports one, and how full its context window is.

![Mission Control, grouped by status](screenshot.png)

*Sample chats in Mango's browser preview.*

## Using it

Open it from the tool strip, the command palette (**Open Mission Control**), `Ctrl/⌘ Shift M`, or `/mission` in a chat.

- **Finished** comes first, followed by **Running**. Choose **Review** to open the result or **Mark read** to
  clear the unread flag in Mango. Right-click a result to dismiss it for this session until its status changes.
  **Restore dismissed** brings those cards back.
- **Last used** holds the five most recently updated idle chats. Other idle chats and Settled start collapsed.
  Use the arrow beside a heading to fold or expand it. Each chat appears once.
- Click a status count to filter the visible cards. **Focus** combines unread results, active work, requests and
  failures. Select the same filter again or choose **All** to return. **Clear filters** also clears project and search.
- **Dashboard** enlarges the status counts and hides setup controls. Press Escape to return.
- The board uses the full width. Cards keep the same column width even in groups with only one chat.
- Project badges use Mango's colors. Matching folder names include parent folders. Hover over the activity text
  to preview recent messages. **Reply** sends a follow-up when you confirm. Mango handles active runs according
  to your follow-up setting.
- The live clock measures time since the last request. **Quiet** means five minutes without a chat update.
  File counts and added or deleted lines come from successful edit and write tools in the latest agent reply.
  Repeated edits can count the same lines more than once.
- **Open a chat** in the current Mango window with a click or Enter. Enable **Display → Open chats on another display**
  to move chats to a separate Mango window on your other monitor. The choice is saved and defaults to off.
  Busy chats stay in the current window, as do all chats when no second display is available.
- **Display** opens inline. Changes apply immediately. Press Escape or click Display again to close. Under **Notifications**, turn off **Enable notifications** to mute all chat alerts and sounds without losing individual preferences.
- **Display → Status flashes and colored borders** toggles the running pulse, completion flash and colored left edges together. Enabled by default.
- **Display** controls compact cards, the summary, usage, archived chats and optional sounds. Hover over a group heading
  to hide it. Select its name in the **Hidden** row to restore it.
- **Sort** by priority, latest activity or title. Running chats always stay in start order, oldest first. Press **/** to search.
- **Answer from the card.** Each pending approval in **Needs you** shows its full command and reason when available, with separate **Allow** and **Deny** buttons. Subagents awaiting approval appear even when normally folded. A plain question (one question, up
  to four options, and/or a typed answer) shows its options as buttons and an **Other…** field: press Enter to send.
  Anything bigger, such as several questions, picking more than one option, or a secret answer, is answered in its chat:
  click the card.
- **Pin** a chat on its card to move it up when inactive. **Copy summary** puts a chat's title, project, status, activity and usage
  on the clipboard. Both are in the card's right-click menu, with Open, Stop and Rename.
- The Stop button appears on a running card when you hover it. **New chat** starts one in the active project; in Project
  grouping each group has its own **+**.
- Arrow keys move between cards, Enter opens one.
- A remote run whose connection dropped is marked on its card. The run goes on in the environment while Mango reconnects.
- Chats that need you are counted on the tool strip and in the titlebar. Optional toasts and system notifications tell
  you when one needs you, fails, or finishes a turn (not for the chat you are looking at).
  Notifications show the project and status above the chat title. Use **Open** on errors or requests to see details before the notice disappears.

## Usage and cost

A card adds up what its chat's messages report: tokens, and cost when the agent's CLI says one (an agent on a
subscription may report tokens only). A chat's sub-agents are counted in its card. The context bar shows how full the
chat's window is and turns warm at 80%. The top of the board adds up the cost of the chats on it. Turn the card figures off
with **Display > Tokens and cost** (or in the plugin's settings), and the board's total with **Display > Summary line**.

## Remote environments

Chats in a project that runs in a remote environment appear on the board like any other, marked with the environment
they run in (`shop on dev`). The board lists the chats of every project open in the window, local or remote, so open
the remote project and its chats show up. It does not open or connect to environments itself.

## Settings

Group the board by, show sub-agent chats as their own cards, show usage, and the notification options. View choices
(grouping, sort, hidden projects, archived) and pinned chats are remembered across restarts.

## What it reaches

The board uses Mango's chat, workspace, UI, settings and storage APIs. Inline answers, approvals, read status, project colors and connection
indicators depend on internal Mango stores. Agent output is rendered as text.

## Developing

Plain JavaScript, no build step. `main.js` holds the app-independent logic as named exports; test it with:

```bash
node --test *.test.mjs
```

Add the folder in **Settings > Plugins > Add from a link > Add local folder**, then press **Reload** after an edit.

### Display → Permissions

Auto-accept edits switches all eligible chats across open projects between Ask and Accept edits, including hidden chats. A dash indicates mixed modes. Turning it off sets all eligible chats to Ask. Archived chats, sub-agents, Plan and Full auto are excluded. Changes apply on the next run and leave pending requests untouched.

The separate new-chat option switches newly created Ask chats to Accept edits while the plugin is active. Turning it off leaves existing chats unchanged. Enable Show permission mode on cards to see each chat's configured mode.

### Mission Control 0.8

- Use **⋯** on a card to select, rename, archive, branch a conversation, repeat its last text request, show the project in Mango Files or change model and permissions. Retry opens a text prompt without attachments. Project defaults save the agent, model and permission mode for new chats.
- Ctrl/Cmd-click cards to select them. The toolbar acts on selected chats in the current filter. Check the recipients before sending a shared message. **Mark all read** applies to the results in that group.
- **Commands** or Ctrl/Cmd+K with the board focused searches chats and actions. New chat uses the focused project when only one is visible.
- **Display → Cards** controls size, live activity, file changes, plan counts, hover previews and the five-minute inactivity hint. Counts come from reported plan updates. High context is flagged at 80% with usage enabled.
- **Display → Board** offers project filters with counters, manual drag ordering within groups and a status-only privacy view. Privacy hides details in Mission Control and silences its alerts. Other Mango windows and app notifications are unaffected.
- **Smart alerts** suppress completion notifications and completion sounds. **Fullscreen** uses the host fullscreen API and falls back to Dashboard if unavailable.

### Mission Control 0.9

- **Views → Save current view** remembers the current search text, project and status filters, grouping, hidden groups, archive visibility and sorting. Recall views from the same menu or by name in **Commands**, or delete them in **Display → Board**. Saved views never change permissions.
- Click the usage total to compare projects or current models. The unpriced column counts tokens for which the agent reported no cost. Model grouping uses the current model of each chat, including earlier replies.
- **⋯ → Add board note** stores a searchable reminder in local plugin storage. Click the note to edit it or clear its text to remove it. Notes are not sent to agents. Avoid storing secrets in notes or saved searches.
- Click the file count to review reported edits from the last reply. The preview stays fixed while new events arrive. Changes made outside reported edit/write tools may be absent.
- **Shared file hints** show when active chats report editing the same path. Click the hint for paths and other chat titles. Relative paths use each worktree or project root. This is a path comparison only. Turn hints off in **Display → Cards**.
- Press **?** or **Ctrl/Cmd+K** while the board has focus. Use arrows to navigate, Enter to open and Escape to return. Space toggles a focused card's selection.

### Mission Control 0.9.2

Chats in other Mango windows stay on the board after their runs end. Unread successes appear in Finished. A chat already seen in the other window moves to Last used or Idle. Failed and Settled use the same groups as local chats. Archived chats are excluded from window sharing. Enable the plugin in both windows. Select a card labeled **Other Mango window** to focus the owning window and open the chat there. Approvals and usage totals stay local to their window. The windows exchange card metadata through BroadcastChannel without sending message bodies or approval commands.

### Mission Control 0.9.3

Use the check icon on a card or **⋯ → Settle** to close the chat tab and move the chat to **Settled**. Expand that group and choose **Mark working** to return it to the active list. Running, queued, waiting, archived and sub-agent chats are excluded. Ctrl/Cmd-click local cards to settle several at once after confirmation. Individual cards in another Mango window support the same status actions when both windows run 0.9.3 or later.
