import { t } from '../i18n'
import type { Key } from '../i18n/en'
import type { IconName } from '../ui/Icon.svelte'

/** Each permission in words, as shown before a plugin is added. They are named in src-tauri/src/plugins/manifest.rs. */
const WORDS: Record<string, [IconName, Key]> = {
  'reader:content': ['book', 'plug.readerContent'],
  'reader:selection': ['marker', 'plug.readerSelection'],
  'library:read': ['grid', 'plug.libraryRead'],
  'library:files': ['book', 'plug.libraryFiles'],
  'library:add': ['plus', 'plug.libraryAdd'],
  'highlights:read': ['notes', 'plug.highlightsRead'],
  'highlights:write': ['pencil', 'plug.highlightsWrite'],
  'bookmarks:read': ['bookmark', 'plug.bookmarksRead'],
  'bookmarks:write': ['bookmark', 'plug.bookmarksWrite'],
  'characters:read': ['person', 'plug.charactersRead'],
  'characters:write': ['person', 'plug.charactersWrite'],
  'stats:read': ['stats', 'plug.statsRead'],
  'fs:folder': ['folder', 'plug.fsFolder'],
  microphone: ['mic', 'plug.microphone'],
  discord: ['share', 'plug.discord'],
  'server:own': ['cloud', 'plug.serverOwn'],
}

export function inWords(permission: string): { icon: IconName; text: string } {
  if (permission.startsWith('network:')) return { icon: 'cloud', text: t('plug.network', { site: permission.slice(8) }) }
  const [icon, key] = WORDS[permission] ?? ['info', null]
  return { icon, text: key ? t(key) : permission }
}
