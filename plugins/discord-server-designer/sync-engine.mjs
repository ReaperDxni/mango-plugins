// Maintainer tool only. Run against a trusted checkout, never from the installed plugin.
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = process.argv[2]
if (!root) throw new Error('Provide the path to the bot repository.')
const files = {
  core: ['errors', 'legacy', 'schema', 'permission-model', 'permission-fixture', 'permissions',
    'thread-permissions', 'security', 'compare'],
  community: ['index', 'activities', 'applications'],
  moderation: ['index'],
  tickets: ['index'],
}
for (const [pkg, names] of Object.entries(files)) {
  await mkdir('engine/' + pkg, { recursive: true })
  for (const name of names) {
    const file = 'discord-' + pkg + '/src/' + name + '.ts'
    let source = await readFile(join(root, 'packages', file), 'utf8')
    source = source.replaceAll("'@reaperdxni/discord-core'", "'../core/index.ts'")
    // The host project also checks indexed access. These lookups follow explicit
    // length checks, matched capture groups or parallel arrays built by the evaluator.
    for (const key of ['counts[index]', 'issues[0]', 'matches[0]', 'roles[0]', 'targets[i]',
      'after.channels[i]', 'next.threads[j]']) source = source.replaceAll(key, key + '!')
    source = source.replace('token.startsWith(', 'token!.startsWith(').replace('ids.add(token.slice(', 'ids.add(token!.slice(')
    if (name === 'compare') {
      // Only the access preset builder. Omit snapshot comparison and writer compatibility.
      const rules = source.match(/type Rule = [^\n]+/)?.[0]
      const fn = source.match(/const posting = [\s\S]+?\n}\n/)?.[0]
      if (!rules || !fn) throw new Error('Review the updated access preset builder.')
      source = "import { OverwriteType, PermissionFlagsBits as P } from 'discord-api-types/v10'\n" +
        "import { SetupError } from './errors.ts'\nimport type { Category } from './schema.ts'\n\n" + rules + '\n' + fn
    }
    await writeFile('engine/' + pkg + '/' + name + '.ts', '// Synced from ' + file + ' by sync-engine.mjs\n' + source)
  }
}

// The shared offline session factory has no CC-specific roles or file access.
const session = await readFile(join(root, 'apps/cc-bot/src/practice-session.ts'), 'utf8')
await writeFile('engine/practice-session.ts', '// Synced by sync-engine.mjs\n' +
  session.replaceAll(/'@reaperdxni\/discord-(core|community|moderation|tickets)'/g, "'./$1/index.ts'"))
