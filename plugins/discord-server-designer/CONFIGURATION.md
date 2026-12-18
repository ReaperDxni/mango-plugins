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

## Legacy adapter

An unversioned root must contain `roles` as a list of names and `categories` as an ordered list. Each category requires `name` and `access`. Optional `roles`, `text` and `voice` arrays contain names. The adapter resolves exact role names, creates fresh IDs and places text before voice in each category. The import dialog supplies the server name. There is no dependency on another repository.

Legacy export displays a warning about the absent server name and internal IDs. Empty lists and default settings are implicit. It blocks conversion for a nonempty description, unsupported channel types, text following voice in one category, or nondefault channel settings. Choose version 1 to preserve those details. The import dialog and workspace picker accept legacy documents. Linked legacy files keep the original format. The designer matches unchanged role and category names and channel names and types within each category. An external rename or move may produce new IDs and appear as a removal and an addition. A legacy server name stays local. Link metadata, including paths and fingerprints, never appears in JSON exports. The JSON editor requires version 1.
