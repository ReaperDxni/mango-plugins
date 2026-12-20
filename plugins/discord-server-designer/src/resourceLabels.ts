export function labels(items: { id: string; name: string }[]) {
  const names = items.map(item => item.name.normalize().trim().replace(/\s+/gu, ' '))
  const withId = (i: number) => names[i] + ' · ' + items[i]!.id
  const labels = names.map((name, i) => names.indexOf(name) === names.lastIndexOf(name) ? name : withId(i))
  // A literal name can match a generated label. Unique IDs then distinguish every final suffix.
  const collision = new Set(labels).size !== labels.length
  return items.map(({ id }, i) => ({ id, label: collision ? withId(i) : labels[i]! }))
}
