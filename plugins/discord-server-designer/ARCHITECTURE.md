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
| src/Dashboard.vue, src/Inspector.vue | Shared visual editor, JSON dialog and offline preview |
| src/main.ts | Native Mango registration, local document storage, workspace export and Git refresh |
| src/preview.ts | Browser-only development entry with IndexedDB persistence |

## Incremental delivery

1. **Foundation, delivered.** Offline document model, local projects, built plugin, validation, legacy import/export, preview and automated tests.
2. **Visual designer, partially delivered.** Basic structure and role editing, drag ordering, inspector, undo and autosave work. Next add multiselect, bulk edits, role metadata, richer templates and custom artwork. Add explicit file binding and conflict detection before offering automatic refresh through Mango file events.
3. **Permissions and simulation.** Model overwrites and members separately from access presets. Test owner, administrator, role combinations and category synchronization against [Discord permissions](https://docs.discord.com/developers/topics/permissions). Add explanations, a matrix and View As.
4. **Content.** Add validated messages, embeds, onboarding and local previews.
5. **Review and recovery.** Compare stable IDs across snapshots, classify risks, export plans and support restore points. Explore agent-reviewed patches via explicit chat drafts and Git diffs. The current slash command opens the tab. There is no automatic agent conversation, skill installation, Git commit or GitHub operation.
6. **Optional Discord integration, subject to explicit approval.** Start with a separate read-only adapter and mock fixtures. Keep guild mappings and credentials outside configuration. Any future write adapter needs approvals, rate limiting, backups and audit records. Deleted message history may be unrecoverable. Persistent bot services would remain optional.
