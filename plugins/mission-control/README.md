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

- **Group by** Status (Last used, Needs you, Running, Queued, Idle, Failed, Done), Project, or Agent, as a grid of cards
  under each heading. Empty groups are left out.
- **Last used** is the first group of the Status view: the five chats you used most recently that are not settled. They
  also stay in their own status group.
- **View** (next to Sort) shows or hides parts of the board: the summary line, tokens and cost on cards, archived chats,
  and every group. Hovering a group's heading also shows a button to hide it. The View button counts what is hidden
  ("View · 2 hidden"). Your choices are remembered.
- **Sort** by what needs attention first, latest activity, or title. **Filter** with the box (press `/`) and the
  project chips.
- **Answer from the card.** A command waiting for approval has **Allow** and **Deny**. A plain question (one question, up
  to four options, and/or a typed answer) shows its options as buttons and an **Other…** field: press Enter to send.
  Anything bigger, such as several questions, picking more than one option, or a secret answer, is answered in its chat:
  click the card.
- **Pin** a chat to keep it first in its group. **Copy summary** puts a chat's title, project, status, activity and usage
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

Mango's plugin API: `chat`, `workspace`, `ui`, `settings` and `storage`. It reads chats, and changes one only through
`chat.stop`, `chat.rename` and `chat.create`. Two features go a little further, through `mango.stores`, which has no
stability promise: **Allow / Deny and answering a question** (answered through Mango's chat store) and the **connection** marker
(reads whether a remote run is reconnecting). If a future Mango moves these, those buttons and the marker go away and
the rest keeps working. No network, no backend calls, nothing sent anywhere. Agent output is drawn as text, never as HTML.

## Developing

Plain JavaScript, no build step. `main.js` holds the app-independent logic as named exports; test it with:

```bash
node --test main.test.mjs
```

Add the folder in **Settings > Plugins > Add from a link > Add local folder**, then press **Reload** after an edit.
