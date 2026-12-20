# Mission Control

A board of every agent chat in every open project. Each card is one chat and shows:

- the **chat** it is (title, agent and model),
- the **project** (and branch) it works in, and the environment for a remote project,
- what it is **doing right now**: a pending approval or question, the tool that is running, or its last words,
- what it has **used**: tokens, the cost when the agent's CLI reports one, and how full its context window is.

![Mission Control with a collapsible grid of Mango orchestrators, segmented phase progress and a Settled list](screenshot.png)

*Sample run in a browser preview with simulated Mango data.*

## Orchestrator cards in 1.7.1

Under **All chats → Status**, each Mango orchestrator has one card with its status, member count and phase progress. Select a card to open its own Mission Control. Collapse **Orchestrators** to make room for chats. Requests, errors and unread results remain visible below the group.

Use the magnifying glass in the group heading to search all runs, including archived ones. On a team board it sits next to **← All chats**. In Project or Agent view, open **Board options** to find it.

**⋯ → Settle** hides that team and its chats from the overview, counts and Missions directory. It also works for running and read-only teams. Mango keeps the run and its chats unchanged. Any open team tab stays available. Mission Control remembers the run ID locally across restarts.

Choose **Undo** in the notification or choose **Settled → Restore** next to the group heading. If every team is settled, the menu opens on **Settled** automatically. Settling an orchestrator is separate from settling a single chat.

## Live activity and handoff in 1.7.0

Hover over a team card to see its active phase, project and member names. The completed count excludes skipped phases. Phase numbers in the activity feed and copied handoff follow the original plan.

Open a native run from **Orchestrators**. Select **Activity** below **Run insights** to see the newest synced events first. Filter by category and team member together. Select **All activity** and **Everyone** to reset. Each tab keeps its own filters. The list scrolls independently and starts collapsed. It works without loaded chats and shows only the history Mango retains.

**Copy handoff** puts this run’s title, ID, status, phase progress, up to four unfinished tasks with owners, issue counts and suggested next steps on the clipboard. Skipped phases do not count toward progress. Check titles and names before sharing. Neither feature includes raw event text, prompts, reports or chat messages. Both work on read-only teams without changing the run and are hidden in status-only privacy mode.

## Team boards and run insights in 1.5.0

A Mango run opens in **Team** view, with the lead and worker chats together. Each card shows the member’s role or name. Use **Board options** to group by status, project or agent. Each run remembers its own grouping during the session.

Select a run under **Orchestrators** and expand **Run insights** below the team name. The active phase opens automatically. The progress bar counts completed phases and excludes skipped phases.

- Expand a phase to inspect its goal, checks, assignments, summary and review findings. Expand a task for its brief and reported result.
- **Team workload** shows assignments across the run, including working and failed tasks. Chat filters do not change these counts.
- Select **Preview** beside a member to inspect their current conversation when available. Environment teams remain read-only.

Insights appear when Mango supplies the run. A new run can show its team before the plan arrives.

## Board controls

- Press **/** to search chats. Select a status count to focus the board.
- Open **Filters** for priority and available project, tag and window filters. Applied filters stay visible when you close the panel. **Clear filters** resets the current board.
- Open **Board options** to group chats, change **Sort**, recall **Views**, adjust **Display** or enter **Dashboard**. Press Escape to close an open panel.
- Each card puts the status and timer above the chat title. Preview and reply controls sit beside usage at the bottom when available. On narrow screens, use the sliders button for phone filters and display settings.

## Mango Orchestrators in 1.6.0

From **All chats**, select a run in **Orchestrators** to open or focus its Mission Control tab. Synced runs appear even before their first chat loads and when their project or worktree is closed.

In **All chats → Status**, a running team keeps its card even with zero loaded chats. Only real chats contribute to counters and chat-specific filters.

Use the magnifying glass to search by title, project or persona. **Active** includes all unarchived runs. Choose **Archived** for history or filter by a specific status. Numbers distinguish repeated titles in the same project. Star a run to pin it above other matches. Favorites store only run IDs locally and survive renames.

Use ↑ and ↓ to move through results, Enter to open a run and Escape to return to the board. Tab reaches the status filter and the actions on each result.

The board includes available idle persona chats for that run. Other closed-project history stays out of the board. Environment teams are read-only. You can inspect chat previews and usage, but chat controls such as reply, retry and approval are unavailable.

**Open in Mango** opens the current run in Mango’s native view, including for read-only teams. If needed, Mission Control asks Mango to open the project first. It checks that the project opened in this window and the same run is still current before switching.

## Missions

Open a project in Mango desktop with a configured provider. Choose **Missions → New mission** on the board. If there are no teams yet, the form opens directly. Execution requires Mango's chat, permission and document storage APIs and is unavailable in the browser preview.

1. Name the mission, choose the project, orchestrator and model, and describe the outcome. Under **Completion, permissions and limits**, include the checks you expect the lead to run.
2. Choose **Automatic team** to let the lead assign roles, or **Custom team** for a lead and 1–15 specialists. Copy Game Development, Full Stack Development, Bug Investigation, Code Review or Feature Development. Expand roles to edit instructions and specialist providers or models. Add or remove specialists, then **Save as preset** under a new name to keep a copy.
3. **Create mission** saves a local draft and opens its dashboard in a new tab. Under **Team details**, **Start mission** sends the planning request and may incur charges. Keep secrets out of instructions, messages and reports. Mango stores them locally and shares mission context with the providers you select.
4. By default, inspect the proposed assignments, dependencies and file ownership before **Approve plan**. The lead reviews completed work and can request corrections. **Approve integration** lets the lead combine results and validate the outcome. Each approval is optional at setup. **Reject** cancels the mission.

### Mission Control for one orchestrator

In **Status**, select an orchestrator card to open its own Mission Control tab. Mango groups persona chats such as Lead, Backend and Frontend by run ID. Mission Control also recognizes its own missions. The main board keeps requests, errors and unread results visible under the team cards.

- **Missions** lists Mango orchestrators, Mission Control missions and provider-managed teams separately. Select any team to open its board. **← All chats** returns to the main board.
- Each team board shows only that team's chats, including sub-agents and earlier mission attempts. Search, status counts, usage, groupings and bulk actions work within that team. Clearing filters stays on the team. Each board remembers its filters and grouping during the session.
- **Team details** opens a plugin mission's controls or the hierarchy for a provider-managed team. The provider controls delegation and stopping.
- Opening the same team again in the active project focuses its existing tab. Mango can restore tabs with the main window. An unavailable team stays empty. Closing a tab leaves scheduling unchanged.

### Supervising a mission

- In **Project** view, **Orchestrator running** appears beside the chat count for running teams. Click it to open a dashboard or choose among several running teams. The button stays visible when the project is collapsed. Pausing scheduling removes that mission from the count even if individual chats are still working.
- Under **Team details**, **Orchestrator** shows the lead’s planning, review, integration and message chats above the specialists. Provider-managed child chats appear under their parent. The connecting lines show who reports to whom. **Depends on** lists prerequisites for each assignment.
- Choose **Open chat** on a card to inspect the conversation. Dashed cards are queued assignments without a new chat yet. Find earlier attempts under **Previous chats**. Use **Hide team** to collapse the specialists or **Assignments** to switch to the detailed list.
- **Message orchestrator** queues a planning turn. Once active chats finish, the lead handles the message before scheduling more work, even while scheduling is paused. Future turns receive your instructions. Messages are unavailable during final integration. Answer tool requests in Mango. Sending extra prompts directly to an assignment chat can invalidate its report.
- **Pause scheduling** leaves active turns running. Adjust parallelism (1–8) and budgets in **Brief and execution settings**. Sequential execution uses one slot. Token and USD limits use reported usage. Missing readings after a turn or a reached limit block new turns. Active turns can exceed the budget.
- For a blocked mission, inspect partial work before **Retry** or **Reassign**, then **Resume scheduling**. **Stop agent** requests a stop for one active assignment where supported. **Cancel mission** permanently ends scheduling and requests stops where supported. Changes remain.
- **Request review** can reopen a completed mission for corrections and integration.
- Progress counts completed assignments, including lead turns. **Review all changes** covers reported edits and writes. For Git projects, **Inspect checkout changes** also lists pending changes from other tools, including staged files. These diffs load on selection and can include work by anyone. Verify the lead’s test report before accepting the result.

### Workspace and permissions

Save editor buffers first. For **Ask first**, start with a clean Git checkout or choose a shared mission worktree where available. Mango creates a branch from HEAD and may copy untracked `.env` files. All teammates share that checkout. Leave commits, merges, pushes and worktree cleanup to the user.

Planning, messages and review use Plan mode. **Plan only** extends it to every turn. Mango handles tool permissions. Architectural approval requests are prompt instructions. File ownership coordinates scheduling and flags reported violations without sandboxing agents.

## Phone view

The board switches to a single column when its panel is 560 pixels wide or narrower. On a wider screen, choose **Board options → Display → Board → Phone view**. Tap the sliders beside the title and choose **Exit phone view** to return to the desktop layout. Automatic phone view ends when the panel widens.

- **Needs you** comes first. Tap a status count to filter, then tap it again to see every status. Use the search field and project selector to narrow the list.
- The sliders open filters for status, tags, priority and connected windows, plus switches for tags and timers. Desktop grouping and card sizes are preserved.
- Use **⋯** for preview, organization, pinning and the available stop or settle action. Approvals stay on the card. Expand the command to read it in full.
- Tap usage for a compact summary by period. The wider desktop view has the detailed reports.

This layout runs inside the Mango desktop plugin host. The native Mango phone app has a separate plugin catalog. In mobile builds that include Mission Control, enable it under **Settings → Plugins** and tap the radar icon on Home. The desktop ZIP cannot be installed in the phone app.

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

## Mission Control 1.0

With Flight Recorder 2.0 enabled, right-click a chat card and select **More actions → Open in Flight Recorder** (under **History** for connected remote chats) to inspect its latest turn. Enable both plugins in each Mango window to review chats from other windows.

### Usage and cost

Click the header to inspect **Today**, **Yesterday**, the last **7** or **30** calendar days, or **All time**. The report follows project and window selection and excludes archived chats. Group by project, current model, agent or chat. In **Chats**, click a title for individual turns. Running tokens and reported charges replace the previous live reading as Mango sends updates. Completed replies take over at the end of the run. A provider may only report a cost when a turn ends.

- **Reported** sums amounts supplied by Mango. A reported zero counts as a price.
- **≈** is an optional approximation for unpriced Codex usage. The header rounds reported and estimated dollars separately and abbreviates tokens. Hover for precise figures or click for the breakdown. Toggle **API estimates** to hide it. Built-in rates use standard short-context API pricing for uncached input and output as of 2026-12-18. See [OpenAI pricing](https://developers.openai.com/api/docs/pricing) and the [model pages](https://developers.openai.com/api/docs/models). Actual subscription billing, caching, long contexts and discounts may differ substantially.
- If Mango identifies the model as **default**, choose its actual model under **Codex default**. **Codex rates** allows custom input and output prices in USD per million tokens. Unknown prices remain **Unpriced tokens**. Clearing an override restores the built-in price when available.
- Mango exposes a chat's current model. Selecting another model also affects historical estimates for that chat. Dates use the reply creation time. Success counts completed replies among observed terminal outcomes. Average time uses measured durations. File counts deduplicate reported successful writes within each reply. A file edited in several turns counts once per turn.

### Windows and reviewing

Use the window selector to switch between all connected windows and a single window. **Ctrl/Cmd+K → Health & windows** lists connections, window names, quiet jobs, pending sequences and snoozed chats. Install the same plugin version in every window.

**Quick preview** displays up to six recent text messages, each limited to 12,000 characters, and reported changes. Review unread results in sequence with **Ctrl/Cmd+K → Review finished**. You can reply, mark read, skip, or settle from the preview. Undo briefly restores working status after settling. The original tab layout stays closed.

Window updates carry metadata and aggregate statistics. Preview, run history, approval details and remote actions use targeted requests between windows of the same Mango installation. The owner checks that an approval is still pending and unchanged before applying the decision. Labels such as File or Terminal are hints based on the request title. Read the actual command before allowing it. Privacy mode suppresses previews and new direct requests in that window. **Display → Board** can enable message and filename search across windows. Each window searches its own text and returns matching chat IDs. Pins and organizer settings are shared locally.

### Organizing and workflows

- Use **⋯ → Organize** to organize a chat. Running order remains stable. Urgent requests and active runs stay visible. A new run clears snooze.
- **Auto-detect** assigns up to one topic using local English and German keywords. It checks your last three text requests, newest first, then the title. When you open the board, it rechecks chats already running, queued or waiting. If the recent requests and title give no match, it looks back through up to 30 user requests in total for these chats. Unrecognized topics stay untagged. Other windows receive the topic label with the usual card metadata. Message text stays in the source window during detection. Disable detection per chat in **Organize** or globally in **Display → Cards**.
- The first manual tag takes precedence on the card. Click it to filter, or click **+N** to manage the other tags. In **Organize**, search for presets such as Unity, Gameplay or Level Design, or type your own tag and press Enter. Save to keep your changes. Removing the automatic tag turns detection off for that chat. Manual tags and rule assignments stay in place when the topic changes. **Ctrl/Cmd+K → Automations → Add tag** offers the same searchable presets.
- **Display → Appearance** controls project and tag colors, rounding, spacing, timers, metadata and OLED mode. Save layout and filters under **Ctrl/Cmd+K → Save workspace profile**. Delete profiles in **Health & windows**.
- **While you were away** summarizes recently updated chats after an absence of at least one minute. **Display → Notifications** can play one reminder after five observed minutes of waiting.
- **⋯ → Tasks & templates → Task queue** starts a sequence in an idle local chat. Separate prompts with a line containing three hyphens. Only a successful reply advances the queue. Cancel remaining work on the card or in Health. Unsent tasks live in memory only. **Ctrl/Cmd+K → Retry all failed** asks for confirmation before resending text without attachments to eligible local chats in the current view.
- **⋯ → Tasks & templates → Save as template** stores a prompt, agent, model and permission mode locally. **Ctrl/Cmd+K → Templates** creates a draft for review. Avoid secrets in saved prompts.
- **Ctrl/Cmd+K → Automations** offers title and project filters. On success, failure or a waiting request, add a tag, pin a chat or notify. A separate delayed archive rule for settled chats starts disabled and requires explicit activation. Delays count from observation in the owner window. The plugin needs to be running for rules to execute. Rules cannot approve requests.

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

### How missions run

`missionHost` creates a fresh Mango chat for each attempt. Provider-managed child chats appear for inspection only. `missionReply` validates structured reports and rejects unknown or circular dependencies. `missionRuntime` schedules up to 24 specialist assignments in waves. In Ask mode overlapping paths serialize work and an empty path list requires exclusive access. The scheduler supplies dependency reports and shared decisions to later turns.

Scheduling runs in the owning window while the plugin is active, even with the board closed. Mango documents store missions and team presets. Revision checks protect writes across windows. The runtime records the chat ID and claims the checkout before sending. On recovery it checks existing chats without replaying uncertain sends. Reopen the project, inspect the chats and workspace, then resume scheduling.

### Display → Permissions

On the main board, Auto-accept edits switches all eligible chats across open projects between Ask and Accept edits, including hidden chats. On a team board it applies only to eligible local chats in that team. A dash indicates mixed modes. Turning it off sets all eligible chats to Ask. Archived chats, sub-agents, Plan and Full auto are excluded. Changes apply on the next run and leave pending requests untouched.

The separate new-chat option switches newly created Ask chats to Accept edits while the plugin is active. Turning it off leaves existing chats unchanged. Enable Show permission mode on cards to see each chat's configured mode.

### Mission Control 0.8

- Open **⋯** on a card. **Agent settings** contains model and permissions, **Tasks & templates** includes branch and repeat, and **More actions** includes history, rename, archive and Mango Files. Retry opens a text prompt without attachments. Project defaults save the agent, model and permission mode for new chats.
- Ctrl/Cmd-click cards to select them. The toolbar acts on selected chats in the current filter. Check the recipients before sending a shared message. **Mark all read** applies to the results in that group.
- Press **Ctrl/Cmd+K** or **?** with the board focused to search chats and actions. New chat uses the focused project when only one is visible.
- **Display → Cards** controls size, live activity, file changes, plan counts, hover previews and the five-minute inactivity hint. Counts come from reported plan updates. High context is flagged at 80% with usage enabled.
- **Display → Board** offers project filters with counters, manual drag ordering within groups and a status-only privacy view. Privacy hides details in Mission Control and silences its alerts. Other Mango windows and app notifications are unaffected.
- **Smart alerts** suppress completion notifications and completion sounds.

### Mission Control 0.9

- **Views → Save current view** remembers the current search text, project and status filters, grouping, hidden groups, archive visibility and sorting. Recall views from the same menu or by name with **Ctrl/Cmd+K**, or delete them in **Display → Board**. Saved views never change permissions.
- Click the usage total to compare projects or current models. The unpriced column counts tokens without a reported amount or applicable estimate. Model grouping uses the current model of each chat, including earlier replies.
- **⋯ → More actions → Add board note** stores a searchable reminder in local plugin storage. Click the note to edit it or clear its text to remove it. Notes are not sent to agents. Avoid storing secrets in notes or saved searches.
- Click the file count to review reported edits from the last reply. The preview stays fixed while new events arrive. Changes made outside reported edit/write tools may be absent.
- **Shared file hints** show when active chats report editing the same path. Click the hint for paths and other chat titles. Relative paths use each worktree or project root. This is a path comparison only. Turn hints off in **Display → Cards**.
- Press **?** or **Ctrl/Cmd+K** while the board has focus. Use arrows to navigate, Enter to open and Escape to return. Space toggles a focused card's selection.

### Mission Control 0.9.2

Chats in other Mango windows stay on the board after their runs end. Unread successes appear in Finished. A chat already seen in the other window moves to Last used or Idle. Failed and Settled use the same groups as local chats. Archived chats are excluded from window sharing. Enable the plugin in both windows. Select a card labeled **Other Mango window** to focus the owning window and open the chat there. See the 1.0 section for cross-window usage and actions.

### Mission Control 0.9.3

Use the check icon on a card or **⋯ → Settle** to close the chat tab and move the chat to **Settled**. Expand that group and choose **Mark working** to return it to the active list. Running, queued, waiting, archived and sub-agent chats are excluded. Ctrl/Cmd-click local cards to settle several at once after confirmation. Individual cards in another Mango window support the same status actions when both windows run 0.9.3 or later.
