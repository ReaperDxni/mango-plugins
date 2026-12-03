# Mission Control

A board of every agent chat in every open project. Each card is one chat and shows:

- the **chat** it is (title, agent and model),
- the **project** (and branch) it works in,
- what it is **doing right now**: a pending approval or question, the tool that is running, or its last words,
- how long ago it moved, and how many sub-agents it has.

## Using it

Open it from the tool strip (the dashboard icon), the command palette (**Open Mission Control**), `Ctrl/⌘ Shift M`,
or `/mission` in a chat.

- **Group by** Status (Needs you, Running, Queued, Idle, Failed, Done), Project, or Agent, as a grid of cards under each heading. Empty groups are left out.
- **Filter** with the search box, the project chips, and the Archived toggle.
- **Click** a card to open its chat. **Right click** for Open, Stop and Rename. The Stop button appears on a running card when you hover it.
- **New chat** starts one in the active project; in Project grouping each column has its own **+**.
- Chats that need you are counted on the tool strip and in the titlebar. Optional toasts and system notifications
  tell you when one needs you, fails, or finishes a turn (not for the chat you are looking at).

## Remote environments

Chats in a project that runs in a remote environment appear on the board like any other, marked with the environment
they run in (`shop on dev`). The board lists the chats of every project open in the window, local or remote, so open
the remote project and its chats show up. It does not open or connect to environments itself.

## Settings

Group the board by, show sub-agent chats as their own cards, and the notification options.
View choices (grouping, hidden projects, archived) are remembered across restarts.

## What it reaches

Only Mango's plugin API: `chat`, `workspace`, `ui`, `settings` and `storage`. It reads chats, never changes one
except through `chat.stop`, `chat.rename` and `chat.create`. No network, no backend calls, nothing sent anywhere.
Agent output is drawn as text, never as HTML.

## Developing

Plain JavaScript, no build step. `main.js` holds the app-independent logic as named exports; test it with:

```bash
node --test main.test.mjs
```

Add the folder in **Settings > Plugins > Add local folder**, then press **Reload** after an edit.
