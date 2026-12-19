import { LayoutDashboard, MessageCircle, ShieldCheck, Ticket, Gavel, CalendarDays, ChartColumn,
  Gamepad2, GitCompare, LayoutList, Shield, Settings } from '@lucide/vue'

export const designPages = [
  { name: 'Server design', icon: LayoutList, description: 'Arrange categories and channels', keywords: 'structure design struktur kategorien kanäle' },
  { name: 'Roles', icon: Shield, description: 'Edit roles and their order', keywords: 'rollen' },
  { name: 'Compare server', icon: GitCompare, description: 'Compare a Discord capture to this design', keywords: 'discord snapshot unterschiede vergleich vergleichen abgleich' },
  { name: 'Server settings', icon: Settings, description: 'Change the server name and description', keywords: 'einstellungen beschreibung' },
] as const
export const modules = [
  { name: 'Administration', icon: LayoutDashboard, description: 'Review setup and access checks', keywords: 'overview start home übersicht verwaltung' },
  { name: 'Onboarding', icon: MessageCircle, description: 'Edit the welcome message and verification', keywords: 'welcome rules verify willkommen begrüßung regeln verifizierung' },
  { name: 'Permissions', icon: ShieldCheck, description: 'Compare profiles and check channel access', keywords: 'matrix view as role bot zugriff rechte berechtigungen' },
  { name: 'Tickets', icon: Ticket, description: 'Open or answer a support request', keywords: 'help bug hilfe anfrage' },
  { name: 'Moderation', icon: Gavel, description: 'Issue a warning or timeout', keywords: 'cases verwarnung stummschalten' },
  { name: 'Events', icon: CalendarDays, description: 'Schedule an event or sign up', keywords: 'waitlist termine veranstaltung anmelden' },
  { name: 'Polls', icon: ChartColumn, description: 'Create a poll or vote', keywords: 'umfrage abstimmen' },
  { name: 'Playtesting', icon: Gamepad2, description: 'Apply to test or review applications', keywords: 'tester bewerbung' },
] as const
export type Module = typeof modules[number]['name']
export type Page = Module | typeof designPages[number]['name']
export const sections = [
  { label: 'Server', items: designPages },
  { label: 'Community', items: modules.slice(0, 3) },
  { label: 'Simulate', items: modules.slice(3) },
]
