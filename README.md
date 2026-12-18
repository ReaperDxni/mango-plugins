<div align="center">

<img src="assets/icon.svg" width="72" height="72" alt="Mango logo">

# Mango Plugins

**Plugins for [Mango](https://github.com/ReaperMaga/mango), the desktop workbench for coding agents.**<br>
Add tool windows, boards, slash commands and checks to the app you run your agents in.

[![Mango](https://img.shields.io/badge/for-Mango%200.4.2%2B-informational)](https://github.com/ReaperMaga/mango)
![Plugins](https://img.shields.io/badge/plugins-3-blue)
![Install](https://img.shields.io/badge/install-no_build-lightgrey)

[**Mango**](https://github.com/ReaperMaga/mango) ·
[**Mango docs**](https://reapermaga.github.io/mango/) ·
[**Write a plugin**](https://github.com/ReaperMaga/mango/blob/main/docs/plugins.md)

</div>

## What this is

Mango loads plugins from the inside: a plugin is a folder with a `mango-plugin.json` manifest and one JavaScript
module, and everything it adds goes through the `mango` object Mango hands to `activate`. This repository holds
plugins made for Mango, one folder each under [`plugins/`](plugins/).

## Plugins

| Plugin | What it does | Needs |
| --- | --- | --- |
| [Mission Control](plugins/mission-control/) | A board of every agent chat across your projects: which agent, which project and branch, what it is doing now, what it has cost, and which ones need you. Approve commands and answer questions from the card. | Mango 0.4.2+ |
| [Flight Recorder](plugins/flight-recorder/) | Replay prompts across Mango windows, compare screenshots, review file changes and copy selected turns as a Markdown handoff. | Mango 0.4.2+ |
| [Discord Server Designer](plugins/discord-server-designer/) | Design, validate and export server structures offline. Includes local projects, a channel inspector and legacy JSON import. | Mango 0.4.2+ |

![Mission Control](plugins/mission-control/screenshot.png)

![Flight Recorder with sample chats](plugins/flight-recorder/screenshot.png)

## Install a plugin

1. Clone this repository.
2. In Mango, open **Settings > Plugins** and choose **Add local folder**.
3. Pick the plugin's folder, for example `plugins/mission-control/`.
4. After you edit a plugin's files, press **Reload** on it.

Mango can also add a plugin from a git link, with the plugin's folder as the subpath. A plugin is trusted code with
the same rights as Mango, so install only ones you trust, and read the code of ones you did not write.

## Write a plugin

1. Make `plugins/<plugin-id>/` with a `mango-plugin.json` and a `main.js` that exports `activate(mango)`.
2. Register what the plugin adds through `mango`: `mango.commands`, `mango.chat`, `mango.ui`, `mango.theme` and so on.
   Everything registered is taken out again when the plugin is turned off.
3. Add the folder in Mango with **Add local folder** and press **Reload** after each edit.

```js
export function activate(mango) {
  mango.commands.register({
    id: 'say-hello',
    title: 'Say hello',
    run: () => mango.ui.toast({ title: `Hello from Mango ${mango.version}` }),
  })
}
```

The module cannot `import` anything: Mango loads it from a `blob:` URL. Vue and every Mango feature come through
the `mango` object, and a plugin with several files is bundled into one first. The full API is in Mango's
[plugin guide](https://github.com/ReaperMaga/mango/blob/main/docs/plugins.md), with the types in
[`plugins/mango-plugin.d.ts`](https://github.com/ReaperMaga/mango/blob/main/plugins/mango-plugin.d.ts).

### House rules

These follow what Mango's own catalog review looks at:

- Do what the README says and nothing else: no telemetry, nothing sent anywhere people did not ask for.
- Draw agent output, chat messages and file contents as text. Never put them into `innerHTML` or `v-html`.
- No secrets in logs, settings or storage, and no code fetched and run at runtime.
- Undo what the plugin makes itself (timers, listeners) in `mango.onDispose`.
- Use Mango's design tokens, so it works in the dark and light theme, and write plain sentence-case labels.

## Test

Keep logic that does not need the app in named exports, so it can be tested with Node alone:

```bash
node --test plugins/*/*.test.mjs
```

Discord Server Designer ships built files and keeps its Vue and TypeScript toolchain in its own folder.
See its [development instructions](plugins/discord-server-designer/README.md#development) for type checking, browser tests and builds.
Use Node.js 24+ for the full test suite.

## Contributing

Use [Conventional Commits](https://www.conventionalcommits.org/) scoped to the plugin: `feat(mission-control): …`,
`fix(mission-control): …`. Bump `version` in a plugin's `mango-plugin.json` with each change people should get.

## Related

- [Mango](https://github.com/ReaperMaga/mango)
- [Mango docs](https://reapermaga.github.io/mango/)
