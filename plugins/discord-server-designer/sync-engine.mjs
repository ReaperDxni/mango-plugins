// Maintainer tool only. Run against a trusted checkout, never from the installed plugin.
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = process.argv[2]
if (!root) throw new Error('Provide the path to the bot repository.')
const files = {
  core: ['errors', 'legacy', 'schema', 'permission-model', 'permission-fixture', 'permissions',
    'thread-permissions', 'security', 'compare', 'compatibility', 'setup', 'simulator',
    'snapshot', 'reconcile', 'observation', 'bot'],
  community: ['index', 'activities', 'applications', 'message-catalog', 'messages', 'bot'],
  moderation: ['index'],
  tickets: ['index'],
}
for (const [pkg, names] of Object.entries(files)) {
  await mkdir('engine/' + pkg, { recursive: true })
  for (const name of names) {
    const file = 'discord-' + pkg + '/src/' + name + '.ts'
    let source = await readFile(join(root, 'packages', file), 'utf8')
    source = source.replaceAll("'@reaperdxni/discord-core'", "'../core/index.ts'")
      .replaceAll("'@reaperdxni/discord-core/bot'", "'../core/bot.ts'")
      .replaceAll("'@reaperdxni/discord-core/permissions'", "'../core/permissions.ts'")
      .replaceAll("'@reaperdxni/discord-core/security'", "'../core/security.ts'")
    // The host project also checks indexed access. These lookups follow explicit
    // length checks, matched capture groups or parallel arrays built by the evaluator.
    for (const key of ['counts[index]', 'issues[0]', 'matches[0]', 'roles[0]', 'targets[i]',
      'after.channels[i]', 'next.threads[j]']) source = source.replaceAll(key, key + '!')
    if (name === 'reconcile') source = source.replace('i => list[i]', 'i => list[i]!').replace('= ordered[i]', '= ordered[i]!')
    source = source.replace('token.startsWith(', 'token!.startsWith(').replace('ids.add(token.slice(', 'ids.add(token!.slice(')
    await writeFile('engine/' + pkg + '/' + name + '.ts', '// Synced from ' + file + ' by sync-engine.mjs\n' + source)
  }
}

// The shared offline session factory has no CC-specific roles or file access.
const session = await readFile(join(root, 'apps/cc-bot/src/practice-session.ts'), 'utf8')
await writeFile('engine/practice-session.ts', '// Synced by sync-engine.mjs\n' +
  session.replaceAll(/'@reaperdxni\/discord-(core|community|moderation|tickets)'/g, "'./$1/index.ts'"))
