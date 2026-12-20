import type { Category } from './model.ts'

export interface CategoryAccess {
  status: 'Post' | 'Read' | 'Hidden'
  reason: string
}

// Like the offline simulator, assume basic viewing and posting for an ordinary member.
export function categoryAccess(category: Category, roleId?: string): CategoryAccess {
  const selected = roleId !== undefined && category.roles.includes(roleId)
  const selection = roleId === undefined
    ? 'This preview uses @everyone alone.'
    : selected ? 'This role is selected.' : 'This role is not selected.'

  switch (category.access) {
    case 'standard':
      return {
        status: 'Post',
        reason: 'Public ignores saved role selections. Everyone can read and post. ' + selection,
      }
    case 'announcements':
      return {
        status: selected ? 'Post' : 'Read',
        reason: 'The Read only preset lets everyone read. Only selected roles can post. ' + selection,
      }
    case 'private':
      return {
        status: selected ? 'Post' : 'Hidden',
        reason: 'The Private preset hides this category by default. Only selected roles can read and post. ' + selection,
      }
  }
}
