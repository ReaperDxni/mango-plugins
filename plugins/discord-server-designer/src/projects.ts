import {validateStudio, type Studio} from './studio.ts'
import type { Link } from './workspace.ts'
import { legacy, resource, validate, type Config } from './model.ts'

export interface Project {
  id: string
  name: string
  config: Config
  link?: Link
  studio?: Studio
  template?: boolean
}
export interface Entry {
  project: Project
  revision: number
}
export interface DocumentStore {
  read(id: string): Promise<{ source: string; revision: number } | null>
  write(id: string, source: string | null, revision: number): Promise<number>
}
export type ProgressStore = DocumentStore
export interface Storage {
  checkpoints: {
    list(projectId: string): Promise<unknown[]>
    add(point: import('./checkpoints.ts').Checkpoint): Promise<void>
  }
  progress?: ProgressStore
  styles?: DocumentStore
  load(): Promise<Entry[]>
  save(project: Project, revision: number): Promise<number>
  recent(key?: string): string | undefined
  remember(id: string, key?: string): void
}
export function starter(name: string, template: string): Config {
  if (template === 'Empty')
    return validate({ version: 1, server: { name, description: '' }, roles: [], categories: [] })
  if (template === 'Minimal')
    return legacy(
      { roles: [], categories: [{ name: 'Community', access: 'standard', text: ['general'], voice: ['Lounge'] }] },
      name,
    )
  const config = legacy(
    {
      roles: ['Admin', 'Moderator', 'Member'],
      categories: [
        {
          name: 'Start Here',
          access: 'announcements',
          roles: ['Admin', 'Moderator'],
          text: ['welcome', 'rules', 'announcements'],
        },
        { name: 'Community', access: 'standard', text: ['general', 'introductions', 'media', 'off-topic'] },
        { name: 'Voice Channels', access: 'standard', voice: ['Lounge', 'Gaming', 'Study Room'] },
        {
          name: 'Staff',
          access: 'private',
          roles: ['Admin', 'Moderator'],
          text: ['staff-chat'],
          voice: ['Staff Room'],
        },
      ],
    },
    name,
  )
  config.categories[0]!.channels[2]!.type = 'announcement'
  config.categories[1]!.channels[0]!.topic = 'A place for everyone to chat and hang out.'
  return config
}

export function create(name: string, config: Config): Project {
  if (!name.trim() || name.length > 100) throw new Error('Enter a project name of 1–100 characters.')
  return { ...resource(name.trim()), config: validate(config) }
}

export function session(store: Storage, entry: Entry) {
  let project = entry.project
  let revision = entry.revision
  let writes = Promise.resolve()
  const undo: Project[] = []
  const redo: Project[] = []
  function edit(next: Project) {
    if (JSON.stringify(project) === JSON.stringify(next)) return
    undo.push(project)
    if (undo.length > 50) undo.shift()
    redo.length = 0
    project = next
  }
  return {
    get value() {
      return project
    },
    get canUndo() {
      return !!undo.length
    },
    get canRedo() {
      return !!redo.length
    },
    change(mutator: (draft: Config) => void, name = project.name) {
      const draft = structuredClone(project.config)
      mutator(draft)
      edit({ ...project, name, config: validate(draft) })
    },
    proposal(config: Config, studio?: Studio) {
      edit({ ...project, config: validate(config), ...(studio ? { studio: validateStudio(studio) } : {}) })
    },
    design(data:Studio) {
      edit({...project,studio:validateStudio(data)})
    },
    bind(link?: Link, config?: Config) {
      if (config) edit({ ...project, config: validate(config) })
      // A file checkpoint stays current when users undo or redo edits.
      project = { ...project, link }
    },
    undo() {
      if (undo.length) {
        redo.push(project)
        project = { ...undo.pop()!, link: project.link }
      }
    },
    redo() {
      if (redo.length) {
        undo.push(project)
        project = { ...redo.pop()!, link: project.link }
      }
    },
    save() {
      const snapshot = project
      const task = writes.then(async () => {
        revision = await store.save(snapshot, revision)
      })
      writes = task.catch(() => {})
      return task
    },
  }
}
