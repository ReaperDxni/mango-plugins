# Flight Recorder

Catch up on work across your open Mango windows. Each entry pairs a request with the agent's response, recorded edits, tool calls and outcome. Select a few entries to prepare a Markdown handoff.

![Flight Recorder showing the folder list and a sample conversation](screenshot.png)

## Install

In **Settings → Plugins → Add local folder**, choose `plugins/flight-recorder/`. Open a project, then use the airplane icon on the right or run **Open Flight Recorder**. Requires Mango 0.4.2 or later. No build or dependencies.

The plugin reads Mango's interface language at activation. German uses **Flight Recorder öffnen**, **Zeit markieren** and **Übergabe**. Other languages use the English interface. Reload the plugin after changing the language.

## Find your way around

Search and the time range are always available above the list. **Filters** opens status, project, agent, outcome and file filters, including **Show subagents**. Close it to see the active filters as removable labels. **Activity** opens the chart, totals and time mark controls. Only one panel opens at a time.

Choose a prompt to read it. Its chat duration stays visible. Open **Statistics** in the chat header for the detailed breakdown. In narrow panes, use the sliders, chart and clipboard icons for filters, activity and handoff.

## New in 2.0

- **More → Replay** plays one prompt in recorded order. Step through the request, tools, individual edits, approvals, notices, response text and outcome. Select a step or drag the slider to jump. Playback advances every two seconds and never executes a command. Mango does not provide exact timestamps for every step.
- **More → Compare images** lets you choose two images from the whole chat. Drag the divider or focus it and use the arrow keys. GIFs can play independently. Two links to the same file on disk both show its current contents.
- **More → Chat labels** adds a named color label to the chat. Save an existing name with a new color to update it. Remove a label with its × button. Choose a label under **Filters** or click a label below the title to filter the timeline.
- **Files changed** gives each file in each turn a review status. Choose **Reviewed**, **Needs changes** or **Unreviewed** and open **Comment** to add or delete local notes. The review filter matches a turn if any file has that state. Comments and labels stay out of handoffs.
- **Filters → Show subagents** enables **More → Agent tree**. Pick a chat in the tree to open it. A prompt number beside a child links to the recorded delegation. Parent links without a known prompt show only the chat.
- **Activity → Statistics dashboard** groups the filtered results by project or agent. Select a name to filter the list. Time sums recorded prompt durations, including parallel work. The dashboard follows the selected chart interval. A star indicates partial reporting.
- **Mission Control 1.0.3** adds **Open in Flight Recorder** to a card's context menu when Flight Recorder is enabled. Opening a chat outside the current filters widens the view. A chat needs at least one recorded agent turn.

In German, the new views are under **Mehr**. Find file reviews under **Geänderte Dateien** and the dashboard under **Aktivität**.

## Catch up

1. Before leaving, choose **Activity → Mark now** or run **Flight Recorder: Mark now** from the command palette. The command replaces any previous mark.
2. On return, open Flight Recorder. A new tab starts at your saved mark. If the tab is already open, choose **Since** in the time range menu. This includes work started since the mark, work still running or waiting, and older turns whose recorded duration puts their finish after the mark.
3. Open **Filters** and pick **Failed** in the chat status bar to find chats whose last run failed, or **Shared files** to see edits to paths touched by several chats. Choose a row to read it. **Open chat** takes you to the original conversation.

Without a mark, Flight Recorder starts with the last 24 hours. **15m**, **1h**, **24h**, **7 days** and **All time** use the agent message's start time. The chart counts starts, with failures in red. Click a bar to narrow the timeline. Click the selected interval to clear it. Totals above the list describe the full chart.

## Filter by chat status

Open **Filters** and click one or more status buttons to show matching chat folders. Click a selected button again to remove it, or use **All chats** to clear the selection. Flight Recorder remembers your selection across restarts.

The labels follow Mission Control. **Finished** means an unread result, **Done** means marked done and **Idle** means ready for a new prompt. **Running**, **Needs you**, **Queued** and **Failed** reflect the current state of the chat. Each folder shows its current status, even when you inspect an older turn.

The numbers count distinct chats with recorded turns matching your time range, search, project, agent, turn outcome and edits filter. A queued chat without any recorded agent turns has no folder yet. Use **All turn outcomes** to filter individual turns independently. For example, combine **Done** with the **Failed** turn outcome to find earlier failures in completed chats.

## Read a conversation

Each chat is a folder. Click its name to show all matching turns underneath, newest first. Several folders can stay open together. The number beside a folder counts matching turns.

The timer beside a folder and the total beside the prompt count sum Mango’s recorded prompt durations across the whole chat, including failed and stopped attempts. Filters do not change this total. Gaps between prompts, background updates and separate subagent chats are excluded. An asterisk marks a partial sum. The detail header shows how many prompts have a duration. A dash means none have been recorded yet.

**Show subagents** is off by default. Check it to include child chats as labeled folders. Hidden subagents are excluded from search, totals, shared files and handoffs.

The timeline shows each prompt’s number within its chat. Numbering starts at 1 in the available history and stays the same when you filter. Agent updates without a prompt have their own label.

Choose a turn to open the full conversation on the right, newest first. Click a prompt header to expand its request, answer, files and tools. Click it again to collapse it. The left-side filters apply to the timeline, so earlier prompts remain available for context. With no boxes checked, **Handoff** uses the expanded turn.

## Chat statistics and live time

The overview below the chat title uses the entire available history of this chat, even when you narrow the timeline. Open **Statistics** (**Statistiken**) to compare duration, tokens, cost and files by prompt. Select a row’s prompt number to open its discussion.

- **Live time** starts at the user request, or the agent message when no request timestamp is available. It updates every second while the agent runs or waits for input. The timer includes time waiting for approvals. When Mango records a duration, it replaces the live estimate.
- **Tokens and cost** use the agent’s input and output counts and reported USD amounts. The latest live reading replaces earlier readings for that turn. A dash means no data, a star marks incomplete coverage and a reported zero stays zero. Costs are never inferred from tokens.
- **Files and lines** count distinct successfully edited paths and the additions and deletions in the recorded patches. Repeated edits can count a line more than once. Missing or truncated patches can omit changes. The statistics panel shows the number of edits with a patch.
- **Failures** count failed turns separately from tool errors. With **Show subagents** enabled, the overview also counts direct child chats with recorded replies. Their usage stays in their own folders.

## Pictures and discussions

Open a prompt and choose **Conversation** to see the request and response as separate comments. Mango renders Markdown, including local image references. The plugin also shows pictures attached to messages, screenshots returned by tools, and standalone local image filenames or file links. Search by attachment name to find a turn.

Click a preview to enlarge it. Press Escape to return. GIFs play when Mango can load the original. If the original is gone, you may see a static thumbnail or an unavailable label. For local file links, Mango reads the current file relative to the chat’s worktree or project. That file may have changed since the conversation.

## Inspect a change

- Search across chat titles, requests, answers, project paths, branches, agents, models, file paths and tool names, targets and summaries. Every search word must match somewhere in the same turn.
- **Edits** shows successful `edit` and `write` calls. Choose **Files changed** on a prompt with successful edits. The green and red counts summarize the recorded additions and deletions. Expand a file with a chevron to see its recorded diff, up to 200 lines. The history icon beside a file finds that exact path in the same project and time range, clearing other filters.
- **Shared files** counts distinct chats in the filtered results, including subagents when enabled. Relative paths match across branches and worktrees of the same project. Two chats can touch a path without conflicting.
- With a timeline entry focused, move with **↑** and **↓**, select with **Space** and open details with **Enter**. In narrow panes, use **Timeline** to return to the list.

## Hand off a selection

Click **Select** above the chat list. Check individual turns or select all matches, including collapsed folders and chats beyond the first 80. Changing filters clears the selection. **Handoff** previews the selected turns, or the current turn if none are checked. Edit the preview to remove sensitive text before using **Copy Markdown**. Edits stay in the preview and disappear when you leave it or change the selection.

The preview uses UTC timestamps and chronological order. Each entry includes up to 400 characters of the request, 1,000 of the answer and eight edit paths. Excerpts end in an ellipsis. If the handoff would exceed 16,000 characters, it keeps the newest complete entries and reports how many it omitted.

## Data and limits

Flight Recorder reads open projects, open chat tabs and active runs. Archived chats are excluded. Enable Flight Recorder 2.0 in each Mango window to see their chats together. **Open chat** focuses the window that owns the chat. On hosts without window support, the view covers the current window.

While the recorder is mounted, other Mango windows use local BroadcastChannel messages to send changed chat histories to it. These include requests, answers, usage, file paths, diffs, notices, image references, tool targets and summaries. They exclude thinking blocks, tool output, approval commands, question answers and image binaries. No history is saved by the plugin. A closed window drops out of the list, with a timeout for unresponsive windows. A chat's branch, model and agent reflect its current settings. Missing outcomes appear as unknown. Agents can change files through shell commands or omit diffs, so use Git for a complete working tree review.

The plugin stores your chat status selection, optional time mark, labels, review states and comments in local plugin storage. Stored reviews survive closing a project. Delete a comment from its review, clear the status with **Unreviewed** and remove labels in **More → Chat labels**. It sends no messages and never downloads web images. It asks Mango to load stored attachments and referenced local or project images for the expanded discussion. Image previews depend on the image APIs available in your Mango version. The handoff excludes tool logs, diffs, thinking and attachments. Requests and answers themselves can contain private information.

## Test

From the repository root, run `node --test plugins/flight-recorder/*.test.mjs`.
