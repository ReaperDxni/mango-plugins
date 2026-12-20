# Discord Server Designer

Plan a Discord server in an offline Mango tab. Create projects, arrange channels, assign category access presets and export reviewable JSON. The editor works without a bot, a hosted service, an agent or a Discord account.

## Install and open

1. In Mango 0.4.2 or newer, open **Settings → Plugins → Browse**. If needed, use **Add repository** with `https://github.com/ReaperDxni/mango-plugins`. Refresh the list and choose **Install** on **Discord Server Designer**. For local development, use **Add local folder** and select the folder containing this README and `mango-plugin.json`.
2. Open a Mango project. Use the layers icon in the tool strip, run **Open Discord Server Designer** from the command palette or type `/discord-designer` in a chat. The command only opens the tab.
3. By default, on first launch the designer creates an editable **Orbit Community** example. Use **+** beside the project selector for a separate project. New projects start empty unless you choose a starter template. The selector also lets you duplicate a project.

The checked-in module and stylesheet are ready to use. No package installation or server is needed in Mango.

## Setups and channel styles

Open **Setups** beside Preview, or search for “Vorlagen”. Choose Minimal, Community, Gaming, Creator or Study. Preview the categories, access presets, roles and channels. Switch between Plain, Symbols, Emoji and Framed to see how the names change.

- Use **+ → Empty → Create project** for a blank server. **Browse setups → Apply setup** fills it in one undoable edit and keeps the server name and description.
- With existing roles or categories, **Setups** creates a separate project. Linked files stay untouched.
- **Add channel → Channel style** also works for individual channels. The symbols become part of the editable names in exported JSON. The preview shows the local layout. Discord may normalize names.

The browser preview uses Midnight colors. In Mango the designer follows the active appearance.

## Find your way around (0.5.0)

The sidebar groups the layout editor, community settings and simulations. Choose **Menu** in narrow tabs to reach the same pages and file actions. Choose **Preview** to open the server tree alongside the editor.

- **Find a task** searches pages, actions, categories, channels and roles. Type `/` when the designer has focus outside a field, enter a search term and use the arrow keys and Enter. Prefix a channel name with `#` to search only channels. The search also recognizes common German task names.
- Open **Edit channels**, **Access matrix** or **Checkpoints** from the search with Enter. Tab moves between controls. Use Space to toggle channels and arrow keys to move between matrix cells. Press Enter to show the selected rule. Escape closes the dialog. In **Review links → Choose**, use the arrow keys to preview a match, Enter to confirm or Escape to cancel.
- **Server design → Add channel** lets you select the destination category before creating a channel. **Roles** and **Server settings** open directly from the navigation.
- **Administration** shows setup checks. Select a check to open its settings. In **Onboarding**, insert member, server and channel placeholders at the cursor. Review a summary of your edits alongside both JSON versions before saving.
- In an exercise, the **Act as** shortcut switches to an available staff profile. Use the profile selector to switch back. A profile change clears unfinished forms for that profile. Submitted exercises stay available according to each profile’s access.

## Bot Management (0.10.4)

Open an [opted-in project](CONFIGURATION.md#bot-management-files) and choose **Community → Bot Management**. In narrow tabs use **Menu**. You can also press `/`, type `bot management` and press Enter.

- Check the seven saved switches and expand **Simulated delivery** warnings for the affected target and suggested fix. **Check permissions** opens the offline audit.
- Use Space or Enter on a switch to preview its impact. **Cancel changes** clears the draft. **Reload** rechecks saved files and keeps pending changes. During a conflict, delivery warnings reflect the latest saved files. Use `/` from any module switch to search and Escape to return. Background checks restore focus to the switch or, if a review closes, to the status heading. Module shortcuts focus the destination heading. Switching projects or closing the tab clears the module draft.
- Switching the active Mango project clears the module draft and its confirmation. The original tab stays inactive until you return to its project.
- If the project disables Bot Management while you are on that page, the Designer returns to **Server design** and keeps any pending draft in this tab. If focus was lost, it moves to the draft notice, **Menu** or **Find a task**. Choose **Discard bot draft** or restore the opt-in and choose **Recheck access**. Failed access checks keep both actions available. Administration rechecks the permission profiles separately before allowing staff actions.
- If the focused **Bot Management** entry disappears from navigation, focus moves to the draft notice or the search button. If a focused search result disappears, focus returns to the search field. Use the arrow keys to choose another result before pressing Enter.
- When access returns, the list scrolls just enough to keep the focused result visible. Escape returns to the original control if available. Otherwise, look for the draft notice or the search button. When access returns automatically, you can press `/` again immediately. A background check respects focus you moved elsewhere.
- A verified save remains confirmed if access is withdrawn afterward. If the Designer cannot verify a write, check `config/bot.json` and the Git diff before retrying. Discarding a draft never undoes a write.
- If the final reload finds a missing or invalid module file after verification, the Designer keeps your draft and blocks saving. Check the Git diff. Restore the original file and choose **Reload** to review again, or choose **Cancel changes** to discard the draft.
- Choose **Review changes** to check the destination, affected actions and optional JSON comparison. **Save reviewed changes** replaces only the linked `config/bot.json`. The Designer reads it back before confirming success. Editing the draft or reloading requires a new review. Simulations then use the saved switches.
- If someone edits the file, the Designer blocks a stale save. **Reload** keeps the draft. Note your intended changes before using **Cancel changes** to adopt the latest file, then reapply and review them. If verification fails, inspect the Git diff before retrying. Avoid concurrent writes.
- **Onboarding** edits the separate welcome template and verification rule. Save a valid rule before enabling verification. Disable verification in the module file before removing its rule.
- **Exercise** opens the selected simulation. Saved switches govern actions and progress imports. Disabled modules keep existing exercise records readable for authorized profiles.

When Mango reports a project change or regains focus, **Checking permissions and modules…** appears while the Designer reads the linked files. The simulation hides private records and pauses actions, clock controls and exports immediately. Progress closes and pending reviews expire. When the check finishes, review any edits again before saving.

If permissions change, unfinished practice forms stay with the selected profile. An exercise with recorded actions pauses. **Permissions** and **Onboarding** use the updated samples immediately. A staff profile active in both versions can use **Progress** to save or export the paused exercise. Restoring requires a matching roster. **Restart exercise** asks for confirmation before clearing recorded actions and unfinished practice forms. It keeps your onboarding draft. If the original permissions return before a restart, the exercise resumes automatically.

All checks run offline. No live bot connection is measured.

## Compare server (0.7.0)

Choose **Server → Compare server** or search for “Vergleich”, “Serververgleich”, “Serverabgleich” or “Serveraufnahme”. **Try an example** creates a fictional capture from the draft. Expand a difference and choose **Open in editor** to jump to the matching item. Return to the comparison to see how a draft edit changes the result.

1. For a real comparison, obtain a private observation from an authorized bot operator. The Designer never requests a Discord token. **Load capture** opens an observation file on your device. In a linked V1 bot project, **Project captures** lists files in the project's `observations/` folder on demand.
2. Check the server ID and capture time. Under **Review links**, review **Open**, **Confirmed** and any **Outdated links** separately. Verify each suggested ID, then select its checkbox and choose **Confirm selected** to link several items together. Changing the filter or links clears the selection. **Link** confirms one suggestion. Start with roles and categories. Channel suggestions appear after linking their category. Ambiguous matches require **Choose**. **Choose** also lists renamed and moved items of the same kind. Names only suggest matches. Integration roles cannot be linked. If a draft item is deleted or a Discord ID disappears from a later capture, choose **Unlink** beside that outdated link. Other links stay intact.
3. Choose **Show comparison** to review differences from the captured server to the current draft. Under **Differences**, combine **Resource type** and **Change type** with a search for a name, draft resource ID or reason. Renamed items match both their captured and draft names. The menus show totals across the comparison. The summary counts matching changes, including multiple changes to one item. **Reset filters** restores the full list. Unlinked objects are preserved. Missing links can appear as new items or conflicts. Expand a **Permissions** change to distinguish same-named captured roles by their full Discord IDs. An unlinked draft role shows its name and **Draft ID** until you confirm a match. The view omits server metadata changes, guild-wide role permissions, messages, threads and live member access.
4. Choose **Preview report** and select **Markdown** or **JSON**. Check the preview before downloading. Both formats include all differences, even those hidden by filters, plus conflicts, open links and preserved items. Keep reports private because they contain names and IDs. Channel topic text and member details are omitted. See [report fields](CONFIGURATION.md#comparison-reports).
5. **Export links** downloads a private file for later use. **Load links** restores it after checking the server, resource types and IDs. Loading another capture for the same guild retains the current links. Switching projects, clearing or closing the tab clears the comparison. No capture is stored in the layout or applied to Discord.

## Administration (0.4.0)

Choose **Administration** under **Community**. The tab runs locally with the current layout. Review the channel and profile checks. Unlinked projects use three fictional profiles and a simplified permission model for practice.

For a linked V1 bot project, extend the root `discord-designer.json` with the simulation role IDs. Replace the sample IDs with stable IDs from your layout. The tester role is optional.

```json
{
  "autoLink": true,
  "administration": {
    "staffRoleIds": ["moderator"],
    "testerRoleId": "playtester"
  }
}
```

Open **Administration** to read the project's version 1 `config/community.json` and the sample profiles in `config/permissions.json`. As of 0.7.1, omit `config/threads.json` if you have no thread scenarios. A malformed or unreadable thread file still pauses exercises and blocks verification saves. Use **Reload** to read updates from disk. Confirming reload discards community edits and resets practice data. See [file formats](CONFIGURATION.md#administration-files).

- **Onboarding** previews welcome messages and verification for the selected profile. Choose a public destination and a member role without private access or restricted posting privileges. The preview flags references a newcomer cannot read. When verification is enabled, saving rechecks the role against the project profiles, channel exceptions and bot hierarchy. Staff, tester and management roles are excluded. Save server edits first. Use **Review settings** and **Save reviewed settings** to replace the linked community file, or download **Export community.json**. Community drafts stay in the tab until saved or exported. They do not use server autosave.
- **Permissions** shows profile or bot access, including explanations for individual channels and threads. Clear **Visible only** to inspect hidden channels. Preview adding a role and review findings. Choose **Compare profiles** for a read-only channel matrix. Pick a permission, use **Differences only** to show where access varies and select a cell to see the reason. The matrix includes active practice timeouts. This models sample data and cannot certify real Discord access.
- **Tickets** lets a member open a request. Switch **Act as** to another staff profile, claim the ticket, reply and close it. Use **Export transcript** on a visible ticket to download its simulated history as JSON. **Moderation** supports warnings, timeouts and revocation. A timeout blocks participation until it expires or is revoked.
- **Events** and **Polls** share the simulation clock. As staff, create an event or poll. Switch profiles to register, join the waitlist or vote. Switch back to staff and use **Advance** to move time forward.
- **Playtesting** supports applications, withdrawals and staff decisions. A decision leaves roles unchanged.

Switching profiles or pages preserves submitted activity. Save before changing the project, link or layout, confirming **Reload** or closing the tab. These actions reset the open exercise. No actions reach Discord.

## Save a simulation (0.6.0)

1. Under **Act as**, choose an active staff profile. Open **Progress → Save locally**. Mango keeps one manual save for the current project and link. Confirm before replacing it.
2. To continue later, select a staff profile and choose **Progress → Resume saved**. Check the action count and clock before choosing **Restore simulation**. Restoring replaces the open exercise, including unfinished forms. **Remove local save** keeps the exercise open.
3. For a portable copy, choose **Export simulation**. In the CC preview, open **Simulation progress → Import simulation** as staff. The same file works in both directions for matching servers and profile setups. The development browser preview of this plugin only supports file transfer.

The backup includes private conversations, moderation, events, votes and applications across all sample profiles. Use fictional data and keep exports private. Layout and onboarding edits have separate save controls. See [simulation files](CONFIGURATION.md#simulation-files).

## Open a bot project automatically (0.3.0)

To opt in, place `discord-designer.json` containing `{ "autoLink": true }` next to the repository's `config` directory. Open that repository as a Mango project, then open the designer. This works in local and Mango environment projects with file access. The designer also recognizes a same-named checkout inside a wrapper folder if it is the only visible directory or JSON entry. Stick to one project root so your drafts stay together.

The first visit opens the existing linked draft or creates one from **config/server.json** (version 1). Look for **Linked** in the toolbar. On later visits the tab remembers your selection for that workspace, including a draft you explicitly unlinked. Use **Workspace** to link it again. A missing or invalid configuration leaves existing drafts intact. Fix the file and reopen the tab. Removing the opt-in file stops automatic discovery. Use **Unlink file** to detach an existing link.

Opening the tab never writes to the workspace or starts the bot. After saving reviewed changes, run the bot's offline checks to load the updated file.

## Link a workspace file manually

1. Open a Mango project and launch the designer. Select **Workspace**. Browse to your server JSON, including files in subfolders. Opening a file creates a linked designer project or selects the existing link. **Open another file** keeps the first project intact. For a new draft use **Create linked file** and review the new version 1 file before confirming.
2. Edit the structure normally. **Saved locally** refers to your draft. Select **Review changes** for a resource summary and both JSON documents. **Save reviewed changes** replaces the linked file in its original format and refreshes Mango's Git status. No Git commit or push runs. Review Git Changes and keep backups.
3. To work with an agent, select **Linked → Copy agent prompt**. Paste it into a Mango chat in the same project and add your request, for example “Create a private Beta category for Testers.” The prompt contains the relative path and editing instructions. You choose whether to send it. Use **Open in Mango** for manual file edits.
4. The active linked project checks its file on opening, Mango file and project events, and window focus. Agent edits and branch changes can trigger these events. A clean, idle draft reloads automatically. Unsaved editor buffers are invisible to the plugin. Save in the editor first. Use **Refresh** in the link dialog if an external editor generated no Mango event.
5. If both sides changed, **Conflict** blocks writing. Review both versions. Export a copy or **Unlink file** to keep your draft independently. **Use file version** asks before replacing the local draft and is undoable during this session. Missing, invalid or incompatible files leave the draft intact. **Unlink file** keeps both the draft and the file.

The active Mango project root must match the link. Links stay local to the designer project and do not transfer to duplicates or exports. The standalone development preview has no workspace access. **Import** and **Export** remain one-time transfers.

## Draft checkpoints

In **Server design → Checkpoints**, enter a name and choose **Save checkpoint**. You can also search for “backup” or “Sicherungspunkt”. Each save creates a separate local copy of the applied server layout. A duplicate project starts with no checkpoints.

Choose **Review** beside a saved name to see what would change in your current draft. **Cancel** leaves it untouched. **Confirm restore** replaces the layout as one undoable edit and saves it locally. A linked file stays unchanged until you explicitly review and save it. Checkpoints remain in local storage and do not travel with exports.

### Check a restore offline

1. Save a checkpoint before editing. In **Edit channels**, select two channels and set slowmode to 15 seconds. Apply the changes.
2. Open **Access matrix** to inspect category access. With more than five custom roles, use **Role columns** to reach the next group. Press Escape to return.
3. In **Checkpoints**, review the saved layout. For each added channel or channel moved between categories, check the channel ID, destination category name and ID, and saved access preset (Public, Private or Read only). Confirm the restore, then export the version 1 JSON.
4. Import that JSON as a separate project. The layout keeps its resource IDs. The new project starts with an empty checkpoint list. Switch back to the original project to review its saved checkpoints.

## Editing offline

- **Import** opens a UTF-8 JSON file or accepts pasted JSON. It creates a separate project. The file picker can open files in your workspace. See [configuration and compatibility](CONFIGURATION.md).
- Select a category or channel in the main list or in **Preview**. Edit the inspector and leave the field to apply. Use the category's **+** for channels. Drag to a row to reorder, or to a category header to append a channel. The inspector also has position buttons and a category selector. The new category's access preset applies immediately.
- In **Server structure**, choose **Edit channels** and select channels across categories. Set a destination, slowmode or age restriction. Blank settings keep existing values. Check the preview and choose **Apply changes**. Moved channels inherit the destination access preset and are appended in server order. Channels already there keep their positions. IDs and references stay intact. One **Undo** restores the whole edit.
- Right-click a resource or use its action menu to edit, duplicate or delete. Deletion requires confirmation. Removing a category also removes its channels. Removing a role clears its category references.
- **Roles** edits custom role names and order. The built-in @everyone role is fixed. Category settings assign roles to access presets. These presets describe intent. They do not measure effective access.
- Open **Access matrix** in **Server design** or **Roles** to preview each category for @everyone and one additional role at a time. Select a cell for its explanation. Public ignores saved selections. Read only allows selected writers to post. Private hides the category from unselected roles. The preview assumes basic viewing and posting rights and excludes channel exceptions, voice participation and profile settings. For sample profiles use **Permissions**.
- **JSON** opens a version 1 editor for the current configuration. **Validate and apply** replaces the configuration as one undoable edit. Select the validation badge for structural warnings. Invalid changes are rejected.
- Use the toolbar or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z with the designer focused outside a text field. Each project has up to 50 undo steps during the tab session. The last valid draft persists locally. Unapplied field text, open dialogs and undo stacks do not persist.
- **Export** previews the JSON. Download or copy it, or use **Save to workspace** in a Mango project. This last action creates a new file under the displayed project root and refreshes Git status. Review the file in Changes before committing. A desktop webview may handle file downloads differently from Chromium. Copy and workspace save are independent alternatives.

## Scope and limitations

Local projects belong to the plugin's installation and can be reopened from different Mango projects. Each has an independent document and history. The browser preview uses its own IndexedDB database per origin. Moving data between these stores requires export and import. A stale revision cannot overwrite a newer draft. If a save fails, export the in-memory copy before reloading. The editor loads the project list when mounted. Concurrent windows do not merge changes.

This release edits server names and descriptions, categories, five channel types, basic roles and access presets. It has no Discord client, live state, editable permission matrix, embed editor, deployment plans or automatic file writes. The banner is sample artwork. Custom icons and banners are planned.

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
