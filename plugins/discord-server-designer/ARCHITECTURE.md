# Architecture and roadmap

## Integration

Mango registers plugins from per-folder manifests. The [Mango plugin guide](https://github.com/ReaperMaga/mango/blob/main/docs/plugins.md) documents main tabs, tool-strip navigation, commands, slash commands, workspace files and local documents. A restorable tab belongs to an open Mango project. Its fixed key focuses the existing tab. The project selector inside the designer is independent of that tab's host project.

Mango loads one module from a blob URL. Vite compiles the Vue single-file components and Lucide icons into an IIFE. The build wrapper supplies Mango's Vue runtime at activation and writes the stylesheet declared in the manifest. The SDK declarations are copied from [Mango](https://github.com/ReaperMaga/mango/blob/main/plugins/mango-plugin.d.ts). No app server, runtime package loading, router or additional state framework is needed.

| Boundary | Responsibility |
| --- | --- |
| src/model.ts | Versioned types, strict normalization, legacy migration, compatibility checks and serializers |
| src/structure.ts | Resource lookup, moves, duplication, deletion and advisory checks |
| src/projects.ts | Templates, independent sessions, validated edits, undo stacks and ordered revision-aware writes |
| src/editor.ts | Reactive project selection, storage status and recovery feedback |
| src/navigation.ts, src/Finder.vue | Shared destinations, task search and keyboard navigation |
| src/Dashboard.vue, src/Inspector.vue | Shared visual editor, JSON dialog and offline preview |
| src/workspace.ts | Path rules, file and draft fingerprints, reviews and checked writes |
| src/WorkspacePanel.vue | File selection, refresh lifecycle, comparison, conflict handling and clipboard prompt |
| src/main.ts | Native Mango registration, local document storage, project file events, file access and Git refresh |
| src/preview.ts | Browser-only development entry with IndexedDB persistence |

## Administration

The plugin bundles the browser-safe simulation code under `engine/`. From the plugin directory a maintainer can refresh this snapshot with `node sync-engine.mjs /path/to/trusted/bot-checkout`. Review the diff, including the preset builder and non-null assertions for indexed access, before testing and rebuilding. The sync tool uses a fixed source allowlist. It never ships with the runtime entry point. Ordinary builds need only this repository and the locked npm packages.

`src/administration.ts` binds synthetic profiles to stable IDs. The Vue administration view owns the simulation clock and per-project community drafts. A shared casebook enforces timeouts across tickets, activities and applications. View As and the read-only profile matrix evaluate the current practice timeouts. The findings list uses the original fixture for reproducibility. The project marker enables file loading, staff and playtester samples. It grants no real privileges.

The sync tool also copies the bot application's offline session into `engine/practice-session.ts`. It wraps successful mutations and rebuilds a fresh session through the same domain rules on import. The plugin never loads code from a linked workspace. `ProgressPanel.vue` requests confirmation before switching sessions. `src/main.ts` stores saves in the `simulations` collection keyed by a digest of project and link identity. Each write or removal checks the revision loaded when the panel opened.

`ServerComparison.vue` keeps a loaded observation and reviewed links for the current project in memory. The shared observation validator and offline reconciliation planner run against copies. The synced setup helper only feeds an in-memory simulator here. The sync allowlist excludes Discord REST clients, live setup and credential loading.

## Bot Management

The adapter in `src/bot-management.ts` checks the active V1 link and opt-in before reading any bot settings. The synced core parser and community audit accept only data. They validate saved references and return simulated delivery issues without persisting message content. No project data enters the engine snapshot. The adapter preserves the exact module text for review and keeps no state between calls. `useBotManagement.ts` scopes reads and drafts to the selected project and link. It ignores late results after a switch. BotManagement.vue presents the frozen review. The Mango adapter revalidates the draft and active link, checks the original file text immediately before writing, and reads back the result. Workspace events never initiate a save. Navigation and search share the same opt-in. The administration session and progress import use the saved switches. A stable policy object lets file updates block actions without erasing session history.

## File synchronization

Each linked local project stores its root, relative JSON path, format and two SHA-256 fingerprints. One tracks the last linked text, the other the normalized representation in its original format. Compare the normalized file and draft against the last shared representation. Identical versions converge, local edits require review, file-only changes can reload and divergent edits block writes. Recheck the exact reviewed text before saving and verify the result after writing. The adapter refreshes Git status and disposes event listeners on unmount. It never polls.

File baselines stay outside undo history. Undoing an incoming reload creates a local edit against the new file version. Agent assistance uses an optional clipboard prompt. No plugin-originated message is sent. The built-in browser preview and Playwright's emulated host do not exercise native filesystem permissions.

## Incremental delivery

1. **Foundation, delivered.** Offline document model, local projects, built plugin, validation, legacy import/export, preview and automated tests.
2. **Visual designer, partially delivered.** Basic structure and role editing, drag ordering, inspector, undo and autosave work. Next add multiselect, bulk edits, role metadata, richer templates and custom artwork. Version 0.2 adds persistent file links, conflict detection and automatic refresh through Mango file events. Version 0.3 adds opt-in V1 discovery, workspace-specific project selection and Mango environment paths.
3. **Permissions and simulation, partially delivered.** Version 0.4 adds profile and bot views, a channel permission matrix, overwrite reasons, access findings, role previews and community exercises. Test owner, administrator, role combinations and category synchronization against [Discord permissions](https://docs.discord.com/developers/topics/permissions). Add an editable matrix.
4. **Content, partially delivered.** Welcome and verification settings include a local preview. Embeds and richer messages remain planned.
5. **Review and recovery.** Compare stable IDs across snapshots, classify risks, export plans and support restore points. Explore agent-reviewed patches via explicit chat drafts and Git diffs. The current slash command opens the tab. There is no automatic agent conversation, skill installation, Git commit or GitHub operation.
6. **Optional Discord integration, subject to explicit approval.** Start with a separate read-only adapter and mock fixtures. Keep guild mappings and credentials outside configuration. Any future write adapter needs approvals, rate limiting, backups and audit records. Deleted message history may be unrecoverable. Persistent bot services would remain optional.
