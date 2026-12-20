# Configuration version 1

The portable document is the desired offline structure. Project ID, project name, storage revisions and undo history stay local. Resource IDs are opaque and local to this configuration. No Discord IDs or credentials are required.

```json
{
  "version": 1,
  "server": {
    "name": "Workshop",
    "description": ""
  },
  "roles": [
    { "id": "r1", "name": "Organizers" }
  ],
  "categories": [
    {
      "id": "c1",
      "name": "Planning",
      "access": "private",
      "roles": ["r1"],
      "channels": [
        { "id": "ch1", "name": "agenda", "type": "text" },
        { "id": "ch2", "name": "Workshop room", "type": "voice", "userLimit": 5 }
      ]
    }
  ]
}
```

## Schema

All fields in the example are required except `userLimit`. Arrays can be empty. The [runtime schema](src/model.ts) rejects unknown fields, duplicate JSON keys, malformed values, invalid references and unsupported versions. Names are single-line strings with non-whitespace content. Length checks count UTF-16 code units.

| Path or field | Rule |
| --- | --- |
| version | Integer 1 |
| server.name, server.description | Name 2–100 characters, description 0–1000 |
| roles | Up to 249 custom roles with distinct trimmed names. The implicit @everyone role is reserved. |
| categories | Up to 500 categories and channels combined. Each category contains at most 50 channels. |
| id, name on each resource | Unique ID across all resources, 1–64 ASCII letters, digits, underscores or dashes. Name 1–100 characters. New IDs are UUIDs. |
| category.access | `standard` for public use, `announcements` for public reading with selected writers, `private` for selected roles only |
| category.roles | Unique IDs of custom roles in this document. Inactive under `standard`. |
| channel.type | `text`, `voice`, `announcement`, `forum` or `stage` |
| channel.topic | Optional text for text and announcement channels up to 1024 characters, or forum channels up to 4096 |
| channel.userLimit | Optional integer from 0 to 99 for voice, 0 to 10000 for stage. Zero means unlimited. |
| channel.slowmode, channel.nsfw | Optional whole seconds from 0 to 21600 and optional boolean. Defaults are 0 and false. |

Array order sets position. Moving or renaming keeps IDs. Duplicating resources generates new IDs. Duplicating a project keeps its resource IDs in an independent document. Output uses a fixed property order, two-space indentation and a trailing newline. The import limit is 1,500,000 UTF-8 bytes and the compact configuration is capped at 900,000 bytes for local storage.

Channel settings follow the [Discord channel resource](https://docs.discord.com/developers/resources/channel#modify-channel). These are offline editor constraints. Feature gates, server-specific limits, permission overwrites and the feasibility of changing an existing Discord channel type are outside this schema.

## Local checkpoints

A checkpoint contains a unique ID, the owning designer project ID, a name (1–100 characters), a UTC creation time and a validated version 1 layout. Restoration checks the project ID and keeps all saved resource IDs and references. The current project name, file link and workspace baseline stay in place. Checkpoints exclude community settings, simulation progress, comparison data and undo history. Mango stores them in a separate collection per project. The browser preview uses a separate IndexedDB object store.

## Legacy adapter

An unversioned root must contain `roles` as a list of names and `categories` as an ordered list. Each category requires `name` and `access`. Optional `roles`, `text` and `voice` arrays contain names. The adapter resolves exact role names, creates fresh IDs and places text before voice in each category. The import dialog supplies the server name. There is no dependency on another repository.

Legacy export displays a warning about the absent server name and internal IDs. Empty lists and default settings are implicit. It blocks conversion for a nonempty description, unsupported channel types, text following voice in one category, or nondefault channel settings. Choose version 1 to preserve those details. The import dialog and workspace picker accept legacy documents. Linked legacy files keep the original format. The designer matches unchanged role and category names and channel names and types within each category. An external rename or move may produce new IDs and appear as a removal and an addition. A legacy server name stays local. Link metadata, including paths and fingerprints, never appears in JSON exports. The JSON editor requires version 1.

## Administration files

These optional project files remain separate from the server layout and legacy export. Activate them with the [administration marker](README.md#administration-040). Each file uses version 1. Only an existing, validated community file can be replaced from Administration.

- `config/community.json` holds a welcome destination and a template of up to 2,000 characters, with optional verification. Supported substitutions are `{member}`, `{server}` and `{channel:ID}`. Channel IDs must resolve to unrestricted, non-NSFW text or announcement channels. Posting restrictions produce a preview warning.
- `config/permissions.json` contains baseline permissions, a highest-first role hierarchy including every server role and `@bot`, sample members and optional channel overrides. Include an empty `overwrites` array if no exceptions apply. See [permission validation](engine/core/permission-fixture.ts).
- `config/threads.json` is optional. Omit it or use `{"version":1,"threads":[]}` for no thread scenarios. Administration checks the `config` directory when loading samples and again before saving a verification rule. A failed directory listing, a folder named `threads.json` or an unreadable or invalid file blocks both checks. See [thread validation](engine/core/thread-permissions.ts).

Example community settings for a layout containing the referenced IDs

```json
{
  "version": 1,
  "welcome": {
    "channelId": "lobby",
    "template": "Welcome to {server}, {member}! Read {channel:rules}."
  },
  "verification": { "rulesChannelId": "rules", "roleId": "member" }
}
```

## Bot management files

Bot management uses the active project's linked version 1 `config/server.json`. The same paths apply inside a matching wrapper directory. To opt in, set these fields in `discord-designer.json` next to the `config` directory. Replace the sample role IDs with existing layout IDs. The staff list must contain at least one role. The tester role is optional. Use distinct IDs for every role. Both the marker and module file are limited to 8192 UTF-8 bytes each.

```json
{
  "autoLink": true,
  "botManagement": true,
  "administration": {
    "staffRoleIds": ["guide"],
    "testerRoleId": "tester"
  }
}
```

Omit `botManagement` or set it to `false` to keep using auto-link and administration without reading a bot file. The marker cannot choose a path. Unlinked drafts, legacy links and links to other workspaces do not participate.

The only module file is `config/bot.json`. Version 1 requires exactly seven boolean switches. This example disables tickets and leaves the other six offline modules enabled.

```json
{
  "version": 1,
  "modules": {
    "welcome": true,
    "verification": true,
    "tickets": false,
    "moderation": true,
    "events": true,
    "polls": true,
    "playtesting": true
  }
}
```

Unknown or duplicate keys, missing switches, unsupported versions and strings such as `"false"` are invalid. Keep welcome and verification settings in [the community file](#administration-files). Enabling verification requires a rules channel and a member role. Existing role and channel references must resolve against the saved layout, including channel placeholders in the welcome template. Module switches do not grant Discord permissions or establish a live connection.

The adapter also requires the permission profiles in `config/permissions.json`. It validates `config/threads.json` and `config/messages.json` when present. Message references to threads require the matching scenarios. Simulated delivery warnings include remediation advice and omit draft contents. The adapter shares its parser and dependency checks with the bot. Bot Management keeps drafts in memory. Saved switches control simulations, including replay. Only **Save reviewed changes** replaces an existing module file. The Designer rechecks the linked project, opt-in, dependencies and exact original text, writes canonical version 1 JSON and verifies the result. Reloading retains pending edits. Switching projects clears them.

## Simulation files

A version 1 `simulation.json` contains `offline: true`, the server name, an ordered roster and a list of successful actions including changes to the clock. Each roster entry records the sample ID, staff and tester flags, rank, protection and initial timeout state. A restore requires the same server name and roster. It replays up to 2,000 actions in a new exercise and rejects invalid input before prompting to replace the open exercise. The file limit is 800,000 UTF-8 bytes.

The file contains no layout, community settings or unsubmitted forms. It cannot be used as `server.json`, `community.json` or a ticket transcript. Mango stores manual saves separately from workspace files.

## Server comparison

A version 1 `*.observation.json` file has kind `discord-observation`, a guild ID, name, capture time, optional count represented by a number or null, and a validated structural snapshot. The 32 MB limit includes the envelope. Snapshot IDs for roles and channels are Discord IDs. The default role and bot use placeholder IDs. Other member overwrite targets use capture-local aliases. Server names, channel topics and resource IDs are private.

The separate `*.bindings.json` file has kind `discord-bindings`, version 1, the same `guildId` and an array of `links` containing one `resourceId` and one `discordId` per entry. The limit is 150 KB. Duplicate targets, integration roles and mismatched or missing IDs block comparison. See [validation and comparison](engine/core/observation.ts).

A capture, a bindings file and a layout have separate lifetimes. Replacing a capture for the same guild keeps the current links available for review. A deleted draft item or missing Discord ID appears under **Outdated links**. **Unlink** removes just that pair. A same-named replacement requires explicit confirmation. Export bindings separately before switching projects.

### Comparison reports

The offline comparison exports the same review in Markdown and JSON. The JSON file has kind `discord-comparison-report`, version 1 and these fields.

- `summary` counts all differences (changes plus conflicts), open links, unconfirmed suggestions, confirmed links and preserved items. It also indicates whether conflicts block the plan.
- `changes` and `conflicts` list the action, resource kind, name, draft ID, risk, reason and readable before and after values.
- `openLinks` lists draft items with an optional suggestion ID (`unconfirmedSuggestionId` is null when absent). Suggestions remain unconfirmed.
- `preserved` lists unlinked captured items by kind, name and ID.

Reports contain private resource names and IDs. They omit channel topic content, member overrides, server metadata and workspace paths. They cannot restore links or replace a capture or layout.
