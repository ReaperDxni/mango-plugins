# Discord Server Designer

Plan a Discord server in Mango. Layout editing works offline. Create projects, arrange channels, assign category access presets and export reviewable JSON. The editor works without a bot, a hosted service, an agent or a Discord account.

## Install and open

1. In Mango 0.4.2 or newer, open **Settings → Plugins → Browse**. If needed, use **Add repository** with `https://github.com/ReaperDxni/mango-plugins`. Refresh the list and choose **Install** on **Discord Server Designer**. For local development, use **Add local folder** and select the folder containing this README and `mango-plugin.json`.
2. Open a Mango project. Use the layers icon in the tool strip, run **Open Discord Server Designer** from the command palette or type `/discord-designer` in a chat. Without arguments the command opens the tab.
3. By default, on first launch the designer creates an editable **Orbit Community** example. Use **+** beside the project selector for a separate project. New projects start empty unless you choose a starter template. The selector also lets you duplicate a project.

The checked-in module and stylesheet are ready to use. No package installation or server is needed in Mango.

## Language, Mango chat and Discord (0.20.0)

Choose **English** or **Deutsch** in the bottom bar. The default follows the browser language for German and otherwise starts in English. The preference applies to this installation. It changes labels, search, new starter layouts and channel suggestions. Switching languages preserves existing server content, imported names, JSON keys and IDs. Some technical diagnostics and simulation details use English.

### Ask Mango to design a server

1. Open a project in the designer. Select **Mango chat**. Enter a task or edit a suggested request. For example, “Create a Support category with a questions text channel and a Help Room voice channel.” For a visual concept, try “Design a violet night city banner and a matching orange fox icon.”
2. **Send to Mango** creates a fresh chat using Mango's configured agent. It sends task instructions and the entered text. Optionally include the names of the server, roles, categories and channels and the channel types. Keep private names and credentials out of requests. The usual Mango agent and provider settings apply.
3. Alternatively, in an existing Mango chat for this project, type `/discord` followed by your task. For example, `/discord Apply the Orbit style to the Community category`. This passes the task without the layout outline. Use exact names. If the designer has no active draft yet, the command opens a prefilled request so you can check the target. If another plugin already uses `/discord`, use `/discord-designer` followed by your task.
4. A matching reply opens a preview. **Apply to draft** saves the entire proposal as one undoable edit. For a request sent from the designer you can enable **Apply this reply to the local draft automatically** before sending. A changed draft, wrong project, invalid action or mismatched response prevents automatic application. Use **Open chat** to read the agent's response. **Ignore reply** stops listening for that proposal. It leaves the agent running in Mango.
5. The chat can create roles, categories and channels, rename existing items, set topics and server details, apply styles and draft messages. Artwork uses agent-selected colors, an optional monogram and vector shapes on a mountain, orbital, city or wave scene. The designer renders the banner and icon locally. Download either image in the preview or save both in the studio. The four preset concepts work without an agent.

The request is an instruction to an agent, whose response format can vary. No agent response grants permission to run the operator or publish content. A linked file still needs a separate reviewed save. Chat functions require a Mango project and configured chat agent. The browser development preview offers local art samples.

### Link a Discord server

- Click **Discord** in the bottom bar. Paste a Discord channel or message link, or a [server ID](https://support.discord.com/hc/en-us/articles/206346498-Where-can-I-find-my-User-Server-Message-ID). Verify the displayed ID and click **Link server**. Only the server ID is saved for this designer project. **Open in Discord** opens the official site. **Unlink** removes the local association.
- For a bot you control, open **Invite a bot** and enter its public application ID. The [Discord bot authorization page](https://docs.discord.com/developers/topics/oauth2#bot-authorization) opens for the linked guild with zero additional permissions requested. Review the installation there. The link does not authenticate the bot, verify membership or import live state.
- Load an observation from the separate operator with **Load capture**. For an unlinked project, check the name and ID and choose **Link and compare**. In Mango, **Latest from project** reads `observations/latest.observation.json` in the active project or the recognized bot wrapper. The designer rejects captures from a different linked server. Check the capture time before using it.
- Confirm resource IDs in **Review links**, including the parent category of a channel. Open **Show comparison** and expand a rename or settings change for a linked item. **Export for operator** creates a private review file for that target. The operator reads fresh Discord state and requires interactive confirmation before a supported update. See [the operator guide](../../tools/discord-operator/README.md). Deletions, live channel creation, role assignment, artwork uploads and message delivery are outside this workflow.

## Setups and channel styles

Open **Setups** beside **Styles**, or search for “Vorlagen”. Choose Minimal, Community, Gaming, Creator or Study. Preview the categories, access presets, roles and channels. Each starter has eleven naming styles.

- Use **+ → Empty → Create project** for a blank server. **Browse setups → Apply setup** fills it in one undoable edit and keeps the server name and description.
- With existing roles or categories, **Setups** creates a separate project. Linked files stay untouched.
- **Setups → Save current as template** creates an independent local copy with the layout and saved studio design. Edit it from Projects. Select it as the **Template source** for a new project.

### Match categories and channels (0.19.0)

1. Open **Styles** on the Server design toolbar, or search for “Server styles” or “Stilvorlagen”. Pick one of eleven pairs. For example, Garden turns the category `Community` into `❀  Community  ❀` and the channel `general` into `ꕤ・general`.
2. Select categories in the preview. Use **None** to start with an empty selection. Toggle **Category names** and **Channel names** independently. **Format category name** in the inspector starts with only that heading selected.
3. Edit either pattern and its letter case. Use `{name}` once, with optional `{icon}` and `{n}` once each. Category numbers follow their position in the server. Channel numbers restart in each category. The icon uses the name, channel type or category access.
4. **Replace built-in decorations and the current pattern** removes a matching wrapper before formatting. To switch from a saved custom format, choose it under **Previous custom style**. Clear the checkbox to keep the original decorations. Plain removes recognized decorations and preserves current spelling. Undo restores changes to capitalization too.
5. Compare **Before** and **After**. Check any duplicate names or length warnings. **Apply style** changes only names in the draft. One **Undo** restores the whole edit. A linked file still requires a separate save.

Open **My styles** to name and save both patterns for use in any local project. In **Add channel** or **Channel designs**, choose **Saved format** to load the channel pattern and case. To share a style, choose **Export style**. **Import style** loads a file into the preview. Use **Save style** to add it to the library or **Apply style** to rename the selected resources. Library changes are independent of layout history. Removing a style requires a second click and leaves existing names unchanged.

### Design new channels

1. Choose **Server design → Add channel**. Pick a category and channel type. Choose one of the **Channel ideas** or enter a name. Suggestions take the type, category and existing names into account. If a strict majority of that category's channels use the same built-in style, the designer selects it for you. Otherwise it starts with Plain. If you choose a format yourself, it stays selected as you switch categories in this dialog.
2. To create a group, choose **Create several at once**. Enter one name per line or click several ideas. Each channel uses the selected type and category. Repeated names trigger a warning. To fill a common group, select a **Channel set** and click **Add missing names**. For example, Support suggests FAQ, questions, tickets, bug reports and feedback. The list skips matching names in the category and in the current input. You can still edit every line or click the individual ideas. The Staff set is offered only for private categories. Changing the type or category keeps your typed lines. Check the destination before creating the batch.
3. Pick a style tile for an immediate preview. For example, with **Framed** and **Title Case**, `support` becomes `【🎫】Support`. **Emoji** turns `announcements` into `📢┃announcements`. Keep **Icon override** empty for automatic icons. The six letter case options include `kebab-case` and `snake_case`.
4. For a custom pattern, include `{name}`. Use `{icon}` for the emoji and `{n}` for a number. For example, `{n}・{icon}・{name}` gives `01・🎧・music` at the start of an empty category. A new batch continues the category numbering. Each final name must fit on one line within 100 characters.
5. Check the names and create the channels. One **Undo** reverses the batch.

### Restyle existing channels

Use **Channel designs** or **Format channel name** in the inspector. Select channels across categories or choose **Select all**. Numbering starts at 01 in the selection's server order. Clear **Replace existing Designer decorations** to keep existing wrappers. Check the before and after text and choose **Apply changes**. IDs and links stay intact.

The resulting names become part of the layout JSON. Discord can normalize names. The CC creation command supports a smaller subset, including plain text-channel names with lowercase letters, digits and hyphens. Check the compatibility details in **Export** or **Validation results** before planning a rollout.

## Export a CC setup copy (0.18.0)

**Export** opens the complete V1 layout by default. Keep this version as your design. For the CC bot's name-based creation command, prepare a separate copy.

1. Choose **Export → Prepare CC copy** or **Format → CC setup copy (V1)**. The task search also accepts “Einrichtungskopie”. **Validation results** offers the same review.
2. Check each adjustment. Changes to channel types and topics appear first. The copy may replace announcements with ordinary text channels and omit nonempty channel topics. Edit proposed names in place. If a name cannot be simplified automatically, fill in a valid name. **Reset names** discards your overrides.
3. Review any blockers with **Edit**. Forum and stage channels, age restrictions, slowmode, user limits and unsupported access structures block the copy. A complete V1 export is still available.
4. Confirm the review when adjustments are needed. Changing names or switching formats resets confirmation. **Download setup copy** saves `discord-cc-setup.json`. **Copy JSON** copies the same data. In Mango, **Save to workspace** creates a fresh file under the displayed root. No linked file is replaced.

The copy preserves resource IDs, order, access presets and role references. CC can match existing resources by name, so verify names and permissions against the target before using a copy. Setup compatibility checks run offline. They cannot establish whether a live server has conflicting resources or the bot can create them. See [the copy rules](CONFIGURATION.md#cc-setup-copy).

## Design studio and access (0.17.0)

- Open **Design studio → Branding** to preview a local icon and banner. **Role display** sets preview colors, group headings and mention indicators. These settings grant no permissions.
- In **Messages**, pick a text or announcement destination. Preview placeholders and an embed with title, description, fields, color and footer. Use **Export messages.json** for a separate CC message catalog. The example uses a fictional member named Alex. Verify delivery separately against the target profiles.
- **Save design locally** keeps the artwork, display settings and message drafts with this project. This is one undoable edit. Layout JSON and checkpoints omit the studio design. Store original artwork separately.
- **Access matrix** lets you change a category preset and the roles allowed to see or post in that category. Review the list, then choose **Apply access changes**. One **Undo** restores the previous rules. **Permissions → Compare profiles** remains a read-only simulation.

The browser preview uses Midnight colors. In Mango the designer follows the active appearance.

## Find your way around (0.5.0)

The sidebar groups the layout editor, community settings and simulations. Choose **Menu** in narrow tabs to reach the same pages and file actions. Choose **Preview** to open the server tree alongside the editor.

- **Find a task** searches pages, actions, categories, channels and roles. Type `/` when the designer has focus outside a field, enter a search term and use the arrow keys and Enter. Prefix a channel name with `#` to search only channels. The search also recognizes common German task names.
- Open **Edit channels**, **Access matrix** or **Checkpoints** from the search with Enter. Tab moves between controls. Use Space to toggle channels and arrow keys to move between matrix cells. Press Enter to show the selected rule. Escape closes the dialog. In **Review links → Choose**, use the arrow keys to preview a match, Enter to confirm or Escape to cancel.
- **Server design → Add channel** lets you select the destination category before creating a channel. **Roles** and **Server settings** open directly from the navigation.
- **Administration** shows setup checks. Select a check to open its settings. In **Onboarding**, insert member, server and channel placeholders at the cursor. Review a summary of your edits alongside both JSON versions before saving.
- In an exercise, the **Act as** shortcut switches to an available staff profile. Use the profile selector to switch back. A profile change clears unfinished forms for that profile. Submitted exercises stay available according to each profile’s access.

## Bot Management

Open an [opted-in project](CONFIGURATION.md#bot-management-files) and choose **Community → Bot Management**. In narrow tabs use **Menu**. You can also press `/`, type `bot management` and press Enter.

- Check the saved switches and expand **Simulated delivery** warnings for the affected target and suggested fix. **Check permissions** opens the offline audit.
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

When Mango reports a project change or regains focus, **Checking permissions and modules…** appears while the Designer reads the linked files. The simulation hides private records and pauses actions, clock controls and exports immediately. The status stays visible as you scroll through the modules. Progress closes and pending reviews expire. When the check finishes, review any edits again before saving. If the profiles are unchanged, the permission matrix keeps its filters and selection. Onboarding returns keyboard focus to the previous control if it is still available and you have not moved elsewhere.

If permissions change, unfinished practice forms stay with the selected profile. An exercise with recorded actions pauses. **Permissions** and **Onboarding** use the updated samples immediately. A staff profile active in both versions can use **Progress** to save or export the paused exercise. Restoring requires a matching roster. **Restart exercise** asks for confirmation before clearing recorded actions and unfinished practice forms. It keeps your onboarding draft. If the original permissions return before a restart, the exercise resumes automatically.

For CC projects with `config/extensions.json`, six switches remain active. The seventh Playtesting flag is preserved for compatibility. Extension settings are read-only. See [the file reference](CONFIGURATION.md#bot-management-files).

All checks run offline. No live bot connection is measured.

## Compare server

Choose **Server → Compare server** or search for “Vergleich”, “Serververgleich”, “Serverabgleich” or “Serveraufnahme”. **Try an example** creates a fictional capture from the draft. Expand a difference and choose **Open in editor** to jump to the matching item. Return to the comparison to see how a draft edit changes the result.

1. For a real comparison, obtain a private observation from an authorized bot operator. The Designer never requests a Discord token. **Load capture** opens an observation file on your device. In a linked V1 bot project, **Project captures** lists files in the project's `observations/` folder on demand.
2. Check the server ID and capture time. Under **Review links**, review **Open**, **Confirmed** and any **Outdated links** separately. Verify each suggested ID, then select its checkbox and choose **Confirm selected** to link several items together. Changing the filter or links clears the selection. **Link** confirms one suggestion. Start with roles and categories. Channel suggestions appear after linking their category. Ambiguous matches require **Choose**. **Choose** also lists renamed and moved items of the same kind. Names only suggest matches. Integration roles cannot be linked. If a draft item is deleted or a Discord ID disappears from a later capture, choose **Unlink** beside that outdated link. Other links stay intact.
3. Choose **Show comparison** to review differences from the captured server to the current draft. Under **Differences**, combine **Resource type** and **Change type** with a search for a name, draft resource ID or reason. Renamed items match both their captured and draft names. The menus show totals across the comparison. The summary counts matching changes, including multiple changes to one item. **Reset filters** restores the full list. Unlinked objects are preserved. Missing links can appear as new items or conflicts. Expand a **Permissions** change to distinguish same-named captured roles by their full Discord IDs. An unlinked draft role shows its name and **Draft ID** until you confirm a match. The view omits server metadata changes, guild-wide role permissions, messages, threads and live member access.
4. Choose **Preview report** and select **Markdown** or **JSON**. Check the preview before downloading. Both formats include all differences, even those hidden by filters, plus conflicts, open links and preserved items. Keep reports private because they contain names and IDs. Channel topic text and member details are omitted. See [report fields](CONFIGURATION.md#comparison-reports).
5. **Export links** downloads a private file for later use. **Load links** restores it after checking the server, resource types and IDs. Loading another capture for the same guild retains the current links. Switching projects, clearing or closing the tab clears the comparison. No capture is stored in the layout or applied to Discord.

Choose **Rehearse changes** on an unblocked comparison to run the plan on an in-memory copy. Review the second comparison for remaining differences. **Export simulated snapshot** downloads the trial result for inspection. Keep your original capture and a layout checkpoint for recovery.

The optional [Discord operator](../../tools/discord-operator/README.md) runs separately from Mango. It can capture or watch one server, and offers an interactive, single-resource update review. The plugin cannot launch it.

## Administration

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
- **Moderation** also lets a member file a report, staff claim and investigate it, and the affected member appeal a decision. Switch profiles to review the next step.
- **Community tools** includes a staff workspace, knowledge base, bug reports, suggestions, giveaways, notification roles, updates and spam and raid exercises. Some actions need a staff profile, enabled extension, eligible roles or a suitable public destination. Use the Orbit Community example to try the workflows locally.
- **Playtesting** supports applications, withdrawals and staff decisions for older exercises. CC projects with extension settings keep archived history read-only.

Switching profiles or pages preserves submitted activity. Save before changing the project, link or layout, confirming **Reload** or closing the tab. These actions reset the open exercise. No actions reach Discord.

## Save a simulation (0.6.0)

1. Under **Act as**, choose an active staff profile. Open **Progress → Save locally**. Mango keeps one manual save for the current project and link. Confirm before replacing it.
2. To continue later, select a staff profile and choose **Progress → Resume saved**. Check the action count and clock before choosing **Restore simulation**. Restoring replaces the open exercise, including unfinished forms. **Remove local save** keeps the exercise open.
3. For a portable copy, choose **Export simulation**. In the CC preview, open **Simulation progress → Import simulation** as staff. Both sides must support the recorded actions and have matching server names, rosters and relevant settings. The development browser preview of this plugin only supports file transfer.
4. In the Designer, **Progress → Import simulation** keeps the selected file while Mango rechecks permissions on return from the file picker. With unchanged access, review the file under the latest module settings and choose **Restore simulation** to confirm. If access changes, check your staff profile before trying again.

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

The editor covers five channel types, category presets and role assignments to those presets. Channel-specific Discord overwrites and real member permissions are outside the editable matrix. The plugin has no Discord client or bot credentials. Captures are point-in-time files. Simulated moderation, messages and protection rules have no live effect.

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

See [architecture](ARCHITECTURE.md), [security](SECURITY.md), [agent instructions](AGENTS.md) and [third-party notices](THIRD-PARTY.txt).

### Verify CC interoperability

Run `node check-cc.mjs /path/to/trusted/CC-Discord-Bot` with dependencies installed in both checkouts. This maintainer-only command imports the other checkout's local TypeScript, so only use trusted code. It exchanges every built-in layout and style, compares creation eligibility, simulates all setup copies and checks access plus second-pass results, verifies all matched category and channel styles with their setup copies, checks a message catalog, and transfers fictional tickets, moderation, appeals and historic applications. The normal plugin build and test suite require no external checkout.
