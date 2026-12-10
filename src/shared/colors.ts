/** Interface colours the user can change. An empty string keeps the built-in palette. */
export interface Colors {
  accent: string
  highlight: string
}

export const DEFAULT_COLORS: Colors = { accent: '', highlight: '' }

export interface ColorPreset extends Colors {
  name: string
}

export const COLOR_PRESETS: ColorPreset[] = [
  { name: 'Verde (por defecto)', ...DEFAULT_COLORS },
  { name: 'Azul', accent: '#2f6fa8', highlight: '#ffa400' },
  { name: 'Violeta', accent: '#6b4fa3', highlight: '#f2c230' },
  { name: 'Rojo', accent: '#b0413a', highlight: '#4fb3a6' },
  { name: 'Ámbar', accent: '#a86a12', highlight: '#2f6fa8' },
  { name: 'Grafito', accent: '#4b5762', highlight: '#ffa400' }
]

const HEX = /^#[0-9a-f]{6}$/i

export const validColors = (value: unknown): value is Colors => {
  const colors = value as Colors | null
  return !!colors && [colors.accent, colors.highlight].every((color) => typeof color === 'string' && (color === '' || HEX.test(color)))
}

/**
 * CSS custom properties for a palette. Neutrals are tinted with the accent so the whole chrome follows it;
 * the dark variants mix toward black, and the accent itself is lightened for dark backgrounds.
 */
export function colorVars({ accent, highlight }: Colors): Record<string, string> {
  const vars: Record<string, string> = {}
  if (accent) {
    const mix = (percent: number, base: string): string => `color-mix(in srgb, ${accent} ${percent}%, ${base})`
    vars['--accent'] = `light-dark(${accent}, ${mix(65, '#ffffff')})`
    vars['--chrome'] = `light-dark(${mix(12, '#f4f4f4')}, ${mix(14, '#0f0f0f')})`
    vars['--surface'] = `light-dark(${mix(4, '#fafafa')}, ${mix(10, '#191919')})`
    vars['--line'] = `light-dark(${mix(18, '#d4d4d4')}, ${mix(20, '#2a2a2a')})`
  }
  if (highlight) vars['--accent2'] = highlight
  return vars
}

export const COLOR_VARIABLES = ['--accent', '--chrome', '--surface', '--line', '--accent2']
