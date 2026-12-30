# Architecture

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

## Chat, localization and Discord links

- `src/locale.ts` provides the translator scoped to the dashboard. The source labels double as English fallback keys. `src/german.ts` contains the German catalog. Starter generation receives a text function for new labels only.
- `src/mangoChat.ts` registers slash commands and listens for a matching thread's turn end through the documented Mango API. The in-memory port is scoped to the Mango project root. The pending request records the target draft and request ID. `src/chatDesign.ts` checks the JSON contract and prepares an independent layout and studio. `src/conceptArt.ts` draws a constrained canvas illustration. `session.proposal` commits both in one history entry.
- `src/discordLink.ts` accepts a numeric guild or a Discord channel URL. The panel loads a validated observation into the existing comparison view. `src/reviewPackage.ts` serializes a one-target transfer for the separate operator. No Discord client or credentials are bundled.

## Administration

The plugin bundles the browser-safe simulation code under `engine/`. From the plugin directory a maintainer can refresh this snapshot with `node sync-engine.mjs /path/to/trusted/bot-checkout`. Review the diff, including the preset builder and non-null assertions for indexed access, before testing and rebuilding. The sync tool uses a fixed source allowlist. It keeps the original applications service and dependency adapter for legacy V1 projects, adjusts imports for the local snapshot, and applies the Designer replay policy. Test the adapted session after each refresh. It never ships with the runtime entry point. Ordinary builds need only this repository and the locked npm packages.

`src/administration.ts` binds synthetic profiles to stable IDs. The Vue administration view owns the simulation clock and per-project community drafts. A shared casebook enforces timeouts across tickets, activities and applications. View As and the read-only profile matrix evaluate the current practice timeouts. The findings list uses the original fixture for reproducibility. The project marker enables file loading, staff and playtester samples. It grants no real privileges.

The sync tool also copies the bot application's offline session into `engine/practice-session.ts`. It wraps successful mutations and rebuilds a fresh session through the same domain rules on import. The plugin never loads code from a linked workspace. `ProgressPanel.vue` requests confirmation before switching sessions. `src/main.ts` stores saves in the `simulations` collection keyed by a digest of project and link identity. Each write or removal checks the revision loaded when the panel opened.

`ServerComparison.vue` keeps a loaded observation and reviewed links for the current project in memory. The shared observation validator and offline reconciliation planner run against copies. The synced setup helper only feeds an in-memory simulator here. The sync allowlist excludes Discord REST clients, live setup and credential loading.

## Bot Management

The adapter in `src/bot-management.ts` checks the active V1 link and opt-in before reading any bot settings. The synced core parser and community audit accept only data. They validate saved references and return simulated delivery issues without persisting message content. No project data enters the engine snapshot. The adapter preserves the exact module text for review and keeps no state between calls. `useBotManagement.ts` scopes reads and drafts to the selected project and link. It ignores late results after a switch. BotManagement.vue presents the frozen review. The Mango adapter revalidates the draft and active link, checks the original file text immediately before writing, and reads back the result. Workspace events never initiate a save. Navigation and search share the same opt-in. The administration session and progress import use the saved switches. A stable policy object lets file updates block actions without erasing session history.

## File synchronization

Each linked local project stores its root, relative JSON path, format and two SHA-256 fingerprints. One tracks the last linked text, the other the normalized representation in its original format. Compare the normalized file and draft against the last shared representation. Identical versions converge, local edits require review, file-only changes can reload and divergent edits block writes. Recheck the exact reviewed text before saving and verify the result after writing. The adapter refreshes Git status and disposes event listeners on unmount. It never polls.

File baselines stay outside undo history. Undoing an incoming reload creates a local edit against the new file version. Agent assistance uses an optional clipboard prompt. No plugin-originated message is sent. The built-in browser preview and Playwright's emulated host do not exercise native filesystem permissions.

## Design and simulation

- `src/channelDesign.ts` supplies the styles for setup generation, creation and bulk edits. It maps common channel names to icons and validates the final string. `NameDesigner.vue` renders examples. Batch edits validate a copy before creating a single history entry. `ChannelBuilder.vue` uses `src/channelSets.ts` to fill missing ideas and checks both category and server limits. Only built-ins participate in automatic majority detection. A selected custom pattern can also identify existing decorations for bulk formatting and filtering suggestions.
- `src/serverStyles.ts` pairs category and channel formats, validates style files and stages the selected renames on a copy. `ServerStyles.vue` keeps patterns, scope and preview in the dialog until Apply. `useStyleLibrary.ts` reads and writes the shared `styles/library` document through a revision-checked store. A failed read or stale write disables changes until reload. The preview upgrades IndexedDB to version 3 by adding a separate object store, retaining projects and checkpoints.
- `CategoryMatrix.vue` stages preset and role changes on a separate layout. The read-only permission evaluator stays independent.
- `src/studio.ts` validates project metadata independently of version 1 layouts and builds a CC catalog against synthetic profiles. `DesignStudio.vue` owns the canvas and file picker. Saved templates are separate projects without workspace links. A checkpoint saves only the applied layout.
- `CommunityTools.vue` and `Practice.vue` drive the practice session. In linked CC projects, extensions come from the opt-in adapter. The local demo uses synthetic settings. Retired applications remain readable. Simulation restores rebuild state from actions, using the current roster.
- `ServerComparison.vue` can rehearse a plan on a snapshot copy and run reconciliation again to measure outstanding differences. `src/setupIssues.ts` reports compatibility with the CC creation command separately from layout validity.

## CC export

`src/setupCopy.ts` operates on a validated copy. It proposes deterministic names without reassigning IDs and records each adaptation for review. Unsupported protections block output. `ExportLayout.vue` holds temporary name overrides and review consent. It offers output only after validation and any required confirmation. Import, editor sessions and linked saves do not call the adapter. `check-cc.mjs` checks the same fixtures against the external bot's offline parser, creation limits and simulator.

## Optional operator

The repository has a standalone Node tool under [tools/discord-operator](../../tools/discord-operator/README.md). It consumes the shared offline schema and observation code. No plugin module imports it. Captures, layouts and confirmed bindings move manually between the tools. The operator reads fresh state before preview and again after confirmation. A simulated result never grants permission to update a server.
