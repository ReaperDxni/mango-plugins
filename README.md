# Mango Plugins

Plugins for the Mango app.

## Layout

```
plugins/    One folder per plugin (mango-plugin.json + main.js)
```

| Plugin | What it does |
|---|---|
| [mission-control](plugins/mission-control/) | A board of every agent chat, grouped by status, project or agent |

Plugins follow Mango's plugin API: see `docs/plugins.md` in the Mango repository.

## Adding a plugin

1. Create `plugins/<plugin-id>/` with a `mango-plugin.json` and a `main.js` that exports `activate(mango)`.
2. Add a short README describing what it does.
3. In Mango, **Settings > Plugins > Add local folder** to try it.
