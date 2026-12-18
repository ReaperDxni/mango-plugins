import { Hash, Volume2, Megaphone, MessagesSquare, Radio, Globe, LockKeyhole, BookOpen } from '@lucide/vue'
export const kinds = { text: Hash, voice: Volume2, announcement: Megaphone, forum: MessagesSquare, stage: Radio }
export const labels = { text: 'Text', voice: 'Voice', announcement: 'Announcement', forum: 'Forum', stage: 'Stage' }
export const scopes = { standard: Globe, private: LockKeyhole, announcements: BookOpen }
export const accessNames = { standard: 'Public', private: 'Private', announcements: 'Read only' }
