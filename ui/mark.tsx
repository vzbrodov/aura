import type { IconProps } from './icons/props.ts'

export const FISH_LOGO_VIEWBOX = { width: 128, height: 128 }
export const FISH_LOGO_PATH = 'M26 98 57 27Q64 11 71 27L102 98Q104 106 94 105L64 39 34 105Q24 106 26 98Z M17 82Q57 86 86 64L90 70Q57 93 17 89Z M92 53a9 9 0 1 1 18 0a9 9 0 1 1-18 0'

/** Keep the shared icon interface used by the app shell. */
export function FishLogo({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} className={className} viewBox="0 0 128 128" aria-hidden="true">
      <path d={FISH_LOGO_PATH} fill="currentColor" />
    </svg>
  )
}
