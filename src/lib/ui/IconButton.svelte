<script lang="ts">
  import Icon, { type IconName } from './Icon.svelte'

  // A round button that is only its icon.
  let {
    icon,
    label,
    size = 18,
    danger = false,
    pressed,
    onclick,
  }: {
    icon: IconName
    /** What it does, for the tooltip and screen readers. */
    label: string
    size?: number
    /** It deletes something: red under the pointer. */
    danger?: boolean
    /** A button that is on or off: on, it is filled with the accent. */
    pressed?: boolean
    onclick: (e: MouseEvent) => void
  } = $props()
</script>

<button class:danger class:on={pressed} aria-pressed={pressed} {onclick} title={label} aria-label={label}>
  <Icon name={icon} {size} />
</button>

<style>
  button {
    display: grid; place-items: center; width: 36px; height: 36px; flex-shrink: 0; padding: 0; border: none; border-radius: 50%;
    color: var(--muted); background: transparent;
  }
  button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent); }
  button.on, button.on:hover { color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); }
  button.danger:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 14%, transparent); }
  :global(html.mobile) button { width: 44px; height: 44px; }
</style>
