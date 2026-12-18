# Discord Server Designer

Plan a Discord server in an offline Mango tab. Create projects, arrange channels, assign category access presets and export reviewable JSON. The editor works without a bot, a hosted service, an agent or a Discord account.

## Install and open

1. In Mango 0.4.2 or newer, open **Settings → Plugins → Browse**. If needed, use **Add repository** with `https://github.com/ReaperDxni/mango-plugins`. Refresh the list and choose **Install** on **Discord Server Designer**. For local development, use **Add local folder** and select the folder containing this README and `mango-plugin.json`.
2. Open a Mango project. Use the layers icon in the tool strip, run **Open Discord Server Designer** from the command palette or type `/discord-designer` in a chat. The command only opens the tab.
3. On first launch the designer creates an editable **Orbit Community** example. Use **+** beside the project selector for a separate project. Choose Minimal, Community or Empty. The selector also lets you duplicate a project.

The checked-in module and stylesheet are ready to use. No package installation or server is needed in Mango.

## Editing offline

- **Import** opens a UTF-8 JSON file or accepts pasted JSON. It creates a separate project. The file picker can open files in your workspace. See [configuration and compatibility](CONFIGURATION.md).
- Select a category or channel in either column. Edit the inspector and leave the field to apply. Use the category's **+** for channels. Drag to a row to reorder, or to a category header to append a channel. The inspector also has position buttons and a category selector. The new category's access preset applies immediately.
- Right-click a resource or use its action menu to edit, duplicate or delete. Deletion requires confirmation. Removing a category also removes its channels. Removing a role clears its category references.
- **Roles** edits custom role names and order. The built-in @everyone role is fixed. Category settings assign roles to access presets. These presets describe intent. They do not measure effective access.
- **JSON** opens a version 1 editor for the current configuration. **Validate and apply** replaces the configuration as one undoable edit. Select the validation badge for structural warnings. Invalid changes are rejected.
- Use the toolbar or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z with the designer focused outside a text field. Each project has up to 50 undo steps during the tab session. The last valid draft persists locally. Unapplied field text, open dialogs and undo stacks do not persist.
- **Export** previews the JSON. Download or copy it, or use **Save to workspace** in a local Mango project. This last action creates a new file under the displayed project root and refreshes Git status. Review the file in Changes before committing. A desktop webview may handle file downloads differently from Chromium. Copy and workspace save are independent alternatives.

## Scope and limitations

Local projects belong to the plugin's installation and can be reopened from different Mango projects. Each has an independent document and history. The browser preview uses its own IndexedDB database per origin. Moving data between these stores requires export and import. A stale revision cannot overwrite a newer draft. If a save fails, export the in-memory copy before reloading. The editor loads the project list when mounted. Concurrent windows do not merge changes.

This release edits server names and descriptions, categories, five channel types, basic roles and access presets. It has no Discord client, live state, permission matrix, member simulation, content designer, deployment plans or automatic workspace synchronization. The banner is sample artwork. Custom icons and banners are planned.

## Development

Use Node.js 24+ in this folder.

```sh
npm ci
npm run typecheck
npm run build
npm test
npx playwright install chromium
npm run test:browser
npm run dev
```

Set `CHROMIUM` to an installed Chromium executable to skip the browser installation. The Playwright suite starts its own loopback server. The development preview uses the same Vue dashboard with a browser storage adapter. Open the printed local URL. Only use this development server on a trusted machine.

After changing sources, rebuild and press **Reload** in Mango's plugin settings. Run `node --test plugins/*/*.test.mjs` from the repository root to cover all plugins. The built entry point and the framework-independent TypeScript core can be tested with Node alone.

See [architecture and roadmap](ARCHITECTURE.md), [security](SECURITY.md), [agent instructions](AGENTS.md) and [third-party notices](THIRD-PARTY.txt).
