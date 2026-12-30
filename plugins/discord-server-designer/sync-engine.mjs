// Maintainer tool only. Run against a trusted checkout, never from the installed plugin.
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = process.argv[2]
if (!root) throw new Error('Provide the path to the bot repository.')
const files = {
  core: ['errors', 'legacy', 'schema', 'permission-model', 'permission-fixture', 'permissions',
    'thread-permissions', 'security', 'compare', 'compatibility', 'setup', 'simulator',
    'snapshot', 'reconcile', 'observation', 'bot', 'self-roles'],
  community: ['index', 'activities', 'onboarding', 'message-catalog', 'messages', 'knowledge', 'knowledge-search',
    'bugs', 'bug-triage', 'suggestions', 'giveaways', 'giveaway-draw', 'practice', 'self-roles', 'updates', 'update-policy'],
  moderation: ['index', 'workflow', 'protection'],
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
    // The universal editor keeps its original V1 application exercise and dependency adapter.
    if (pkg === 'community' && name === 'index') source = source.replace('createApplications, restoreApplications', 'createApplications')
    if (pkg === 'core' && name === 'bot') source = source.replace('if (first) throw new SetupError(first.message)', `if (first) throw new SetupError(first.message)
  if (options.testerRoleId && !layout.roles.some(role => role.id === options.testerRoleId))
    throw new SetupError('Check administration.testerRoleId against the roles in config/server.json.')`)
    // The host project also checks indexed access. These lookups follow explicit
    // length checks, matched capture groups or parallel arrays built by the evaluator.
    for (const key of ['counts[index]', 'issues[0]', 'matches[0]', 'roles[0]', 'targets[i]',
      'after.channels[i]', 'next.threads[j]']) source = source.replaceAll(key, key + '!')
    const checked = {
      bugs: ['notifications[0]', 'history[0]'], suggestions: ['notifications[0]', 'published[0]', 'history[0]'],
      'giveaway-draw': ['sample[0]', 'winners.push(pool[index]'],
      'knowledge-search': ["token.split('-', 1)[0]", '[...input.all][0]'],
      knowledge: ['revisions[i - 1]', 'revisions[recoveredFrom - 1]', 'revisions[sourceRevision - 1]', 'data.articles[id - 1]'],
      updates: ['const first = history[0]'],
      'self-roles': ['previous[key]', 'next[key]', 'next[flag]', 'proposed.threads[j]'],
      protection: ['events[i - 1]', 'counter.entries[0]'],
    }
    for (const key of checked[name] ?? []) source = source.replaceAll(key, key + '!')
    if (name === 'messages') source = source.replace('const [item] = catalog.messages', 'const item = catalog.messages[0]!')
      .replace('const [card] = catalog.templates', 'const card = catalog.templates[0]!')
    if (name === 'reconcile') source = source.replace('i => list[i]', 'i => list[i]!').replace('= ordered[i]', '= ordered[i]!')
    source = source.replace('token.startsWith(', 'token!.startsWith(').replace('ids.add(token.slice(', 'ids.add(token!.slice(')
    await writeFile('engine/' + pkg + '/' + name + '.ts', '// Synced from ' + file + ' by sync-engine.mjs\n' + source)
  }
}

// The shared offline session factory has no CC-specific roles or file access.
const session = await readFile(join(root, 'apps/cc-bot/src/practice-session.ts'), 'utf8')
// Adapt replay to Mango's stricter module policy. Keep historical CC applications
// readable while preserving the original exercises in non-CC projects.
const local = session
  .replaceAll(/'@reaperdxni\/discord-(core|community|moderation|tickets)'/g, "'./$1/index.ts'")
  .replace('requireModuleWrite as requireModule,', 'ModuleDisabled,')
  .replace('restoreApplications', 'createApplications')
  .replace('export { requireModule }', `export function requireModule(modules: BotConfig['modules'] | undefined, id: BotModuleId) {
  if (modules && !modules[id]) throw new ModuleDisabled('The ' + id + ' module is disabled in config/bot.json.')
}`)
  .replace('updateContext?: UpdateContext)', 'updateContext?: UpdateContext, retired = false)')
  .replace('commands.set(name, args => run(args as A))', `commands.set(name, args => {
      if (module && modules && Object.hasOwn(modules,module) && !(retired && module === 'playtesting'))
        requireModule(modules,module as BotModuleId)
      return run(args as A)
    })`)
  .replace('else if (module) requireModule', `else if (retired && module === 'playtesting') throw new SetupError('Playtesting is retired for this CC project.')
      else if (module) requireModule`)
  .replace(/  const applications = restoreApplications[\s\S]*?    const data = readJson/, `  const applications = createApplications(profiles, cases.muted)
  applications.submit = record('playtesting', 'application.submit', 2, applications.submit)
  applications.withdraw = record('playtesting', 'application.withdraw', 2, applications.withdraw)
  applications.review = record('playtesting', 'application.review', 3, applications.review)
  if (source !== undefined) {
    const data = readJson`)
  .replace('  })\n  // Only service-generated', '  }\n  // Only service-generated')
  .replace("if (!command) throw new SetupError(invalid)", "if (!command) throw new SetupError('Unknown simulation action. Open the file in its original Designer or check notification panels.')")
  .replace("} catch {\n        if (row", "} catch (error) {\n        if (error instanceof ModuleDisabled) throw error\n        if (row")
await writeFile('engine/practice-session.ts', '// Synced by sync-engine.mjs\n' + local)
