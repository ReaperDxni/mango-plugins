# ![Mango Plugins](assets/banner.svg)

<div align="center">

**Three plugins for [Mango](https://github.com/ReaperMaga/mango) 0.4.2+** · No build required

[Install](#installation) &nbsp; · &nbsp; [Develop](#development) &nbsp; · &nbsp; [Mango docs](https://reapermaga.github.io/mango/)

</div>

<table>
  <tr>
    <td width="32%">
      <a href="plugins/mission-control/screenshot.png"><img src="plugins/mission-control/screenshot.png" alt="Mission Control board with three teams and their progress"></a>
    </td>
    <td>
      <h3><a href="plugins/mission-control/">Mission Control</a></h3>
      <p>Track agents across projects on one board. Approve commands and answer questions without switching chats.</p>
    </td>
  </tr>
  <tr>
    <td width="32%">
      <a href="plugins/flight-recorder/screenshot.png"><img src="plugins/flight-recorder/screenshot.png" alt="Flight Recorder showing a prompt, the agent’s reply and the files changed"></a>
    </td>
    <td>
      <h3><a href="plugins/flight-recorder/">Flight Recorder</a></h3>
      <p>Replay prompts, review file changes and compare screenshots. Copy selected turns as a Markdown handoff.</p>
    </td>
  </tr>
  <tr>
    <td width="32%">
      <a href="assets/discord-server-designer.png"><img src="assets/discord-server-designer.png" alt="Discord Server Designer with the Orbit Community channel list and settings"></a>
    </td>
    <td>
      <h3><a href="plugins/discord-server-designer/">Discord Server Designer</a></h3>
      <p>Design a Discord server offline. Arrange channels, check role permissions and export your layout as JSON.</p>
    </td>
  </tr>
</table>

## Installation

1. Open **Settings → Plugins → Browse** in Mango.
2. If the plugins are missing, choose **Add repository**, paste `https://github.com/ReaperDxni/mango-plugins` and refresh the list.
3. Choose **Install** next to the plugin you want.

**Local installation** — Clone this repository, select **Settings → Plugins → Add local folder** and choose a directory such as `plugins/mission-control/`. Press **Reload** after editing its files.

> Plugins run with the same permissions as Mango. Review the code and install only plugins you trust.

## Development

<details>
<summary><strong>Write a plugin</strong></summary>

Create a folder under [`plugins/`](plugins/) with a `mango-plugin.json` manifest and a `main.js` entry point. Mango calls `activate(mango)` when the plugin starts and removes registered commands when it stops.

```js
export function activate(mango) {
  mango.commands.register({
    id: 'say-hello',
    title: 'Say hello',
    run: () => mango.ui.toast({ title: `Hello from Mango ${mango.version}` }),
  })
}
```

Mango loads the module from a `blob:` URL. Bundle imports into a single file and access Vue and Mango APIs through `mango`. Use the [local installation steps](#installation) to try your plugin.

[Plugin guide](https://github.com/ReaperMaga/mango/blob/main/docs/plugins.md) · [API types](https://github.com/ReaperMaga/mango/blob/main/plugins/mango-plugin.d.ts)

</details>

<details>
<summary><strong>Test and contribute</strong></summary>

Keep logic that runs outside Mango in named exports. Run the full Node.js test suite from the repository root with Node.js 24 or later.

```bash
node --test plugins/*/*.test.mjs
```

Discord Server Designer ships built files and has its own Vue and TypeScript toolchain. See its [development instructions](plugins/discord-server-designer/README.md#development) for type checking, browser tests and builds.

### Review checklist

- Keep behavior consistent with the README. Avoid telemetry and send data only when the user requests it.
- Render agent output, messages and file contents as text. Never pass them to `innerHTML` or `v-html`.
- Keep secrets out of logs, settings and storage. Never fetch and execute code at runtime.
- Clean up timers and listeners in `mango.onDispose`.
- Use Mango’s design tokens for both light and dark themes. Write labels in sentence case.

Use [Conventional Commits](https://www.conventionalcommits.org/) scoped to the plugin, for example `feat(mission-control): …` or `fix(flight-recorder): …`. Bump `version` in the plugin’s `mango-plugin.json` for each change users should receive.

</details>
