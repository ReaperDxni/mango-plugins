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

- **Finished** shows successful unread results at the top until Mango marks them as seen. **Running** follows
  immediately below. Both take priority within project and agent groups. **Last used** excludes both and Done.
- Each card carries Mango's colored project badge and name. Matching names include parent folders.
- **All projects** selects a project. **All chats** filters by status or pins and counts each chat once.
  **Clear filters** restores the full selection without changing hidden groups.
- **Open a chat** with a click or Enter. On a second display Mango opens a separate chat window and moves the
  chat there until that window closes. Busy chats, single-display setups and older hosts open locally.
  Shift-click or choose **Open here** to stay local. Disable **Open chats on another display** in Display to
  make this the default. With several other displays, Mango uses the first one it reports.
- **Display** controls compact cards, the summary, usage and archived chats. Hover over a group heading
  to hide it. Select its name in the **Hidden** row to restore it.
- **Sort** by priority, latest activity or title. Press **/** to search.
- **Answer from the card.** A command waiting for approval has **Allow** and **Deny**. A plain question (one question, up
  to four options, and/or a typed answer) shows its options as buttons and an **Other…** field: press Enter to send.
  Anything bigger, such as several questions, picking more than one option, or a secret answer, is answered in its chat:
  click the card.
- **Pin** a chat on its card to move it up within running or other chats. **Copy summary** puts a chat's title, project, status, activity and usage
  on the clipboard. Both are in the card's right-click menu, with Open, Stop and Rename.
- The Stop button appears on a running card when you hover it. **New chat** starts one in the active project; in Project
  grouping each group has its own **+**.
- Arrow keys move between cards, Enter opens one.
- A remote run whose connection dropped is marked on its card. The run goes on in the environment while Mango reconnects.
- Chats that need you are counted on the tool strip and in the titlebar. Optional toasts and system notifications tell
  you when one needs you, fails, or finishes a turn (not for the chat you are looking at).

## Usage and cost

A card adds up what its chat's messages report: tokens, and cost when the agent's CLI says one (an agent on a
subscription may report tokens only). A chat's sub-agents are counted in its card. The context bar shows how full the
chat's window is and turns warm at 80%. The top of the board adds up the cost of the chats on it. Turn the card figures off
with **View > Tokens and cost on cards** (or in the plugin's settings), and the board's total with **View > Summary line**.

## Remote environments

Chats in a project that runs in a remote environment appear on the board like any other, marked with the environment
they run in (`shop on dev`). The board lists the chats of every project open in the window, local or remote, so open
the remote project and its chats show up. It does not open or connect to environments itself.

## Settings

Group the board by, show sub-agent chats as their own cards, show usage, and the notification options. View choices
(grouping, sort, hidden projects, archived) and pinned chats are remembered across restarts.

## What it reaches

The board uses Mango's chat, workspace, UI, settings and storage APIs. Inline answers, approvals, connection
indicators and opening a separate chat window depend on internal Mango stores. The plugin queries local monitor
geometry through Mango's backend and delegates chat transfers to the windows store. If monitor lookup or the
transfer fails, the chat opens locally. Agent output is rendered as text.

## Developing

Plain JavaScript, no build step. `main.js` holds the app-independent logic as named exports; test it with:

```bash
node --test main.test.mjs
```

Add the folder in **Settings > Plugins > Add from a link > Add local folder**, then press **Reload** after an edit.
