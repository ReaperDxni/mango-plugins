# Optional Discord operator

This Node.js 24+ command-line tool runs outside Mango. The Designer plugin works without it. The operator reads one approved guild, saves private observations and optionally reviews one narrowly scoped Discord update. Development tests use synthetic responses. Verify the setup on a disposable guild before production use.

## Prepare a private host

1. Keep the two source folders together at their original paths. The operator reuses the Designer's version 1 parser and observation validators. From the repository root, install the locked dependencies and run the offline tests.

   ```sh
   (cd plugins/discord-server-designer && npm ci --ignore-scripts)
   cd tools/discord-operator
   npm ci --ignore-scripts
   npm test
   ```

2. Use a bot authorized for the target server. Prefer a dedicated read-only bot for observation. Supply `DISCORD_GUILD_ID` and `DISCORD_BOT_TOKEN` through the operator host's private environment. Keep the token out of command arguments, Mango, chat, source control and logs.
3. Set `DESIGNER_STATE_DIR` to a private directory outside the checkout or use the default `./state` in the operator directory. Use a trusted parent directory. On Unix the directory must be private to the account running the tool, normally mode 0700. On Windows restrict the directory ACL yourself. New files use mode 0600 where supported. The program does not encrypt data or prune old files.

Use the commands below from `tools/discord-operator`. The ID argument must match the configured guild. The shell variables for file paths and draft ID refer to files you have already reviewed.

## Capture or watch

```sh
npm run operator -- capture "$DISCORD_GUILD_ID"
npm run operator -- watch "$DISCORD_GUILD_ID"
```

- **capture** writes one timestamped `*.observation.json`. Inspect the guild ID and the capture time before using it.
- **watch** runs in the foreground with only the [Guilds gateway intent](https://docs.discord.com/developers/events/gateway#gateway-intents). It refreshes `latest.observation.json` on connection, after channel or role changes and every five minutes. Events are grouped over 15 seconds. A failed read leaves the previous capture in place. Stop with Ctrl+C. This command installs no service and performs no Discord writes.
- Captures contain guild, role and channel names, IDs, topics, structural settings and permission overwrites. Member overwrite targets use capture-local aliases. Captures omit message history and credentials. Protect server IDs, names, audits, terminal output and backups. Only share them with approved operators.

## Review one downloaded file

In the designer, link the server, load an observation, confirm the target and parent IDs and open the comparison. Expand a supported rename or settings change and choose **Export for operator**. Save the private file outside version control. The transfer includes the current explicit settings for one target, including its topic when present. Review every proposed field even when you started from a rename.

With the same private host and environment as above, set `REVIEW_FILE` to the downloaded file path. For a read-only check, run the following command.

```sh
npm run operator -- preview "$DISCORD_GUILD_ID" "$REVIEW_FILE"
```

For an authorized update, use `npm run operator -- review "$DISCORD_GUILD_ID" "$REVIEW_FILE"` in an interactive terminal. The operator requires the same fresh reads, explicit confirmation and audit as the longer workflow below. It rejects a package for a different guild or with additional targets. A review is not an approval.

## Review a change

1. In Mango, use **Compare server → Load capture**. Confirm resource IDs explicitly under **Review links**, including the parent category of a channel. Keep the layout checkpoint and original capture. Inspect the comparison and optionally rehearse it on a copy.
2. **Export links** and export the version 1 server layout. Set `LAYOUT` and `BINDINGS` to the private paths. Set `DRAFT_ID` to one resource ID from the layout. Neither a rehearsal result nor a comparison report is a valid input.
3. Use **preview** to read fresh Discord state and print the proposed change. Check the guild, bot, target ID, previous values and requested fields. A preview has no write effect.

   ```sh
   npm run operator -- preview "$DISCORD_GUILD_ID" "$LAYOUT" "$BINDINGS" "$DRAFT_ID"
   ```

4. Only when authorized to change that resource, start **review** in a private interactive terminal. Inspect the fresh plan. To proceed, type the displayed `UPDATE <guild-id> <discord-resource-id>` phrase within two minutes. Any other input cancels the review.

   ```sh
   npm run operator -- review "$DISCORD_GUILD_ID" "$LAYOUT" "$BINDINGS" "$DRAFT_ID"
   ```

An update can rename an existing, bound [role](https://docs.discord.com/developers/resources/guild#modify-guild-role) or [category or channel](https://docs.discord.com/developers/resources/channel#modify-channel). For channels it can also set an explicit topic, supported slowmode or user limit. Omitted settings are preserved. The parent must match. The tool checks channel access or role hierarchy and rejects managed roles. It never creates, moves or deletes resources, changes permissions, sets age restrictions, assigns roles, posts messages or enforces moderation.

After confirmation the operator rereads both input files and Discord state. A changed review is rejected. Before sending a single update it records the prior observation and a pending audit. A fresh read verifies the requested fields. Check for a verified audit and resulting observation. Treat a pending audit without a verified result, a timeout or an unverified result as an uncertain change. **Inspect Discord, the audit and a new capture before retrying.** Reads and writes are separate requests. A concurrent change can race the last check. There is no automatic rollback. To revert supported fields, compare the pre-change observation with the latest one and review a new change explicitly.

The observation adapter is derived from CC Discord Bot. See [LICENSE-CC](LICENSE-CC).
