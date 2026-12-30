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

## Local language and Discord preferences

Mango storage keeps `language` (`en` or `de`) and `guild.<project ID>` (one decimal server ID or empty). The browser preview uses the same keys prefixed with `designer.` in local storage. Neither key is part of the project, a template, layout JSON or a checkpoint. Only newly generated starter content and suggestions are localized. Existing resource IDs and names are preserved.

## Chat proposals and operator reviews

A pending chat request is held in memory. The response is a single JSON object with `request` matching the issued identifier and `actions`, a list of 1–64 operations. The 64 KiB limit applies before JSON parsing. The designer accepts a single JSON or discord-design code fence. It validates every operation and the final V1 layout and studio before committing. A saved design includes rendered images, not chat history. Each artwork can specify up to 32 solid polygons, with 3–80 points per polygon on a 100 × 100 grid.

The separate `discord-review.json` document has `kind: "discord-review"`, version 1, `guildId`, `resource`, a minimal `layout` and `bindings`. A channel review includes its parent. The placeholder server name, empty role lists and standard category access are only structural fields for validation. The operator uses the selected target's name and supported explicit settings and checks current permissions itself. This file may include topics. Keep it private. Do not import it as a layout, a capture or a report.

## Local design metadata

A project may also have a `template` flag and a `studio` object. These fields are local project data. The version 1 layout schema is unchanged. Applied names are stored directly in `category.name` and `channel.name`. Layouts contain no references to the style library.

Studio stores compressed artwork, display settings keyed by role ID and up to 100 message drafts. Its JSON budget is 84,000 UTF-8 bytes. The local image picker accepts PNG, JPEG or WebP up to 5,000,000 bytes each. It center-crops icons to 112 × 112 and banners to 540 × 216. A saved template copies this design and the layout without linking to a workspace file.

**Export messages.json** generates a separate version 1 catalog with a template and destination per draft. The local preview uses synthetic permissions. Keep a backup of any existing CC catalog and merge deliberately. Export does not read or overwrite the linked catalog. Layout exports and checkpoints omit the studio object.

## Server style files

**Styles → My styles → Export style** downloads one independent UTF-8 JSON file. The 8 KiB import limit applies before parsing. The following six keys are required. Duplicate keys, extra properties and unsupported versions are rejected.

```json
{
  "version": 1,
  "name": "Night garden",
  "categoryPattern": "❀ {name} ❀",
  "categoryCase": "Title Case",
  "channelPattern": "{n}・{icon}・{name}",
  "channelCase": "kebab-case"
}
```

A style name takes 1–48 characters without surrounding spaces. Each single-line pattern takes up to 100 characters and includes exactly one `{name}`. Optional `{icon}` and `{n}` fields can each appear once. Other braces are invalid. Case choices are `Original`, `kebab-case`, `snake_case`, `Title Case`, `UPPER CASE` and `lower case`. The resulting names must fit within 100 characters. The preview also validates the full layout size.

The local library holds up to 32 uniquely named styles. Names are compared after NFC normalization and lowercasing. The library stores no project selection, category IDs, channels, artwork, message drafts or role data. A configuration export, workspace file, template or checkpoint stores only applied names. Back up reusable patterns separately with **Export style**.

## Local checkpoints

A checkpoint contains a unique ID, the owning designer project ID, a name (1–100 characters), a UTC creation time and a validated version 1 layout. Restoration checks the project ID and keeps all saved resource IDs and references. The current project name, file link and workspace baseline stay in place. Checkpoints exclude community settings, simulation progress, comparison data and undo history. Mango stores them in a separate collection per project. The browser preview uses a separate IndexedDB object store.

## Legacy adapter

An unversioned root must contain `roles` as a list of names and `categories` as an ordered list. Each category requires `name` and `access`. Optional `roles`, `text` and `voice` arrays contain names. The adapter resolves exact role names, creates fresh IDs and places text before voice in each category. The import dialog supplies the server name. There is no dependency on another repository.

Legacy export displays a warning about the absent server name and internal IDs. Empty lists and default settings are implicit. It blocks conversion for a nonempty description, unsupported channel types, text following voice in one category, or nondefault channel settings. Choose version 1 to preserve those details. The import dialog and workspace picker accept legacy documents. Linked legacy files keep the original format. The designer matches unchanged role and category names and channel names and types within each category. An external rename or move may produce new IDs and appear as a removal and an addition. A legacy server name stays local. Link metadata, including paths and fingerprints, never appears in JSON exports. The JSON editor requires version 1.

## CC setup copy

A setup copy uses the same V1 schema. It contains no migration metadata. The complete export stays the source for future editing. Layout import and workspace links never invoke the conversion. Do not use a setup copy as a backup of the original.

- Name suggestions reserve valid original names first. Roles, categories and each category's channel list are separate uniqueness scopes. The copy uses case-insensitive comparisons and adds suffixes such as `-2` when needed. Manual overrides are keyed by ID and must be unique. Check renamed roles carefully on servers with existing roles.
- Text names are reduced to lowercase ASCII letters, digits and hyphens. German umlauts become `ae`, `oe` and `ue`, and `ß` becomes `ss`. For example, `📢┃Ankündigungen` becomes `ankuendigungen`. Plain category, role and voice names can retain Unicode letters. Names without a usable suggestion require input. Index numbering remains part of the name.
- An announcement may become a text channel and a nonempty topic may be removed in the copy. The review flags each occurrence. Forum and stage channels, age restrictions, nonzero slowmode and nonzero user limits block output. Empty categories, an empty layout, restricted categories without roles and voice channels in read-only categories also block output.
- All resources and their IDs remain in their original order with their original access presets and role references. Both the Designer validator and the CC creation compatibility check must accept the result. No fields are added to the server schema. Declining a change leaves the complete export available.

## Administration files

These optional project files remain separate from the server layout and legacy export. Activate them with the [administration marker](README.md#administration). Each file uses version 1. Only an existing, validated community file can be replaced from Administration.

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

The base module file `config/bot.json` requires exactly seven boolean switches in version 1. This example disables tickets and preserves the Playtesting flag.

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

### CC extension settings

Opted-in projects can provide `config/extensions.json`. An example with two extensions enabled follows.

```json
{
  "version": 1,
  "modules": { "knowledgeBase": true, "suggestions": true }
}
```

Other accepted boolean keys are `bugs`, `giveaways`, `selfRoles` and `updates`. Omitted keys default to false. With this file present, the adapter also checks optional `config/self-roles.json` and `config/bug-triage.json`. See [panel validation](engine/core/self-roles.ts) and [triage criteria](engine/community/bug-triage.ts). The Designer reads these files without writing to them. New extension actions require the corresponding switch. Restoring past extension activity runs the domain checks again, including checks against the current roster.

With extension settings, the six active base modules exclude Playtesting. The archived flag stays unchanged during review. A deleted tester role may remain in an old CC marker. Missing staff roles still block the module check. Without the extension file, linked V1 projects retain the older seven-switch behavior and strict tester role check. Unlinked demos enable the extension examples using synthetic profiles.

## Simulation files

A version 1 `simulation.json` contains `offline: true`, the server name, an ordered roster and a list of successful actions including changes to the clock. Each roster entry records the sample ID, staff and tester flags, rank, protection and initial timeout state. A restore requires the same server name and roster. It replays up to 2,000 actions in a new exercise and rejects invalid input before prompting to replace the open exercise. The file limit is 800,000 UTF-8 bytes.

The file contains no layout, community settings or unsubmitted forms. It cannot be used as `server.json`, `community.json` or a ticket transcript. Mango stores manual saves separately from workspace files.

## Server comparison

A version 1 `*.observation.json` file has kind `discord-observation`, a guild ID, name, capture time, optional count represented by a number or null, and a validated structural snapshot. The 32 MB limit includes the envelope. Snapshot IDs for roles and channels are Discord IDs. The default role and bot use placeholder IDs. Other member overwrite targets use capture-local aliases. Server names, channel topics and resource IDs are private.

The separate `*.bindings.json` file has kind `discord-bindings`, version 1, the same `guildId` and an array of `links` containing one `resourceId` and one `discordId` per entry. The limit is 150 KB. Duplicate targets, integration roles and mismatched or missing IDs block comparison. See [validation and comparison](engine/core/observation.ts).

A capture, a bindings file and a layout have separate lifetimes. Replacing a capture for the same guild keeps the current links available for review. A deleted draft item or missing Discord ID appears under **Outdated links**. **Unlink** removes just that pair. A same-named replacement requires explicit confirmation. Export bindings separately before switching projects.

**Rehearse changes** runs against a copy of the validated capture. The resulting `rehearsal.snapshot.json` is a version 1 `offline-snapshot` with a simulated state. It has no observation envelope and cannot serve as a Discord capture or write approval.

### Comparison reports

The offline comparison exports the same review in Markdown and JSON. The JSON file has kind `discord-comparison-report`, version 1 and these fields.

- `summary` counts all differences (changes plus conflicts), open links, unconfirmed suggestions, confirmed links and preserved items. It also indicates whether conflicts block the plan.
- `changes` and `conflicts` list the action, resource kind, name, draft ID, risk, reason and readable before and after values.
- `openLinks` lists draft items with an optional suggestion ID (`unconfirmedSuggestionId` is null when absent). Suggestions remain unconfirmed.
- `preserved` lists unlinked captured items by kind, name and ID.

Reports contain private resource names and IDs. They omit channel topic content, member overrides, server metadata and workspace paths. They cannot restore links or replace a capture or layout.
