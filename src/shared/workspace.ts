export type Scheme = 'system' | 'light' | 'dark'
export type Network = 'online' | 'slow' | 'offline'

export interface Preset {
  name: string
  width: number
  height: number
  dpr: number
  mobile: boolean
  /** What the screen loses to hardware; phones default to an island. */
  cutout?: Cutout
}

const CUTOUTS = ['island', 'notch', 'hole', 'none'] as const
export type Cutout = (typeof CUTOUTS)[number]

export interface Device extends Preset {
  id: string
  x: number
  y: number
  scheme: Scheme
  reducedMotion: boolean
  network: Network
}

export interface Workspace {
  mode: 'browser' | 'devices'
  zoom: number
  pan: { x: number; y: number }
  focusedId: string | null
  /** True shows every device on a canvas; false simulates one at a time. */
  compare: boolean
  safeAreas: boolean
  sync: { navigation: boolean; scroll: boolean; input: boolean }
  devices: Device[]
  presets: Preset[]
}

// Generic size classes, not claims about specific hardware.
export const BUILTIN_PRESETS: Preset[] = [
  { name: 'Móvil pequeño', width: 360, height: 740, dpr: 3, mobile: true },
  { name: 'Móvil', width: 390, height: 844, dpr: 3, mobile: true },
  { name: 'Móvil grande', width: 430, height: 932, dpr: 3, mobile: true },
  { name: 'Tablet', width: 768, height: 1024, dpr: 2, mobile: true },
  { name: 'Tablet grande', width: 1024, height: 1366, dpr: 2, mobile: true },
  { name: 'Portátil', width: 1366, height: 768, dpr: 1, mobile: false },
  { name: 'Escritorio', width: 1920, height: 1080, dpr: 1, mobile: false }
]

const model = (name: string, width: number, height: number, dpr: number, cutout: Cutout): Preset => ({ name, width, height, dpr, mobile: true, cutout })

// CSS viewport sizes in portrait, not physical pixels. Typed in by hand: check
// the maker's spec before relying on an exact value.
export const MARKET_PRESETS: { group: string; presets: Preset[] }[] = [
  {
    group: 'iPhone',
    presets: [
      model('iPhone SE', 375, 667, 2, 'none'),
      model('iPhone 13 / 14', 390, 844, 3, 'notch'),
      model('iPhone 15 / 16', 393, 852, 3, 'island'),
      model('iPhone 16 Plus', 430, 932, 3, 'island'),
      model('iPhone 17 / 16 Pro', 402, 874, 3, 'island'),
      model('iPhone Air', 420, 912, 3, 'island'),
      model('iPhone 17 Pro Max', 440, 956, 3, 'island')
    ]
  },
  {
    group: 'Android',
    presets: [
      model('Galaxy S24 / S25', 360, 780, 3, 'hole'),
      model('Galaxy S24+ / S25+', 384, 832, 3.75, 'hole'),
      model('Galaxy A55', 480, 1040, 2.25, 'hole'),
      model('Pixel 8', 412, 915, 2.625, 'hole'),
      model('Pixel 9', 412, 923, 2.625, 'hole')
    ]
  },
  {
    group: 'iPad y tablets',
    presets: [
      model('iPad mini', 744, 1133, 2, 'none'),
      model('iPad 10th gen / Air 11"', 820, 1180, 2, 'none'),
      model('iPad Pro 11"', 834, 1210, 2, 'none'),
      model('iPad Air 13"', 1024, 1366, 2, 'none'),
      model('iPad Pro 13"', 1032, 1376, 2, 'none'),
      model('Galaxy Tab S9', 800, 1280, 2, 'none')
    ]
  }
]

const GAP = 48

export function createDevice(preset: Preset, existing: Device[]): Device {
  return {
    ...preset,
    id: crypto.randomUUID(),
    x: existing.reduce((right, d) => Math.max(right, d.x + d.width + GAP), 0),
    y: 0,
    scheme: 'system',
    reducedMotion: false,
    network: 'online'
  }
}

export type Kind = 'phone' | 'tablet' | 'screen'

export const kindOf = ({ mobile, width, height }: Preset): Kind => (!mobile ? 'screen' : Math.min(width, height) < 600 ? 'phone' : 'tablet')

// [status area, home indicator] per cutout.
const PHONE_INSETS: Record<Cutout, [number, number]> = { island: [59, 34], notch: [47, 34], hole: [32, 24], none: [20, 0] }

/** Typical insets of the cutout type, not measured per model. */
export function safeArea(device: Preset): { top: number; right: number; bottom: number; left: number } {
  const kind = kindOf(device)
  if (kind === 'screen') return { top: 0, right: 0, bottom: 0, left: 0 }
  if (kind === 'tablet') return { top: 24, right: 0, bottom: 20, left: 0 }
  const [top, bottom] = PHONE_INSETS[device.cutout ?? 'island']
  if (device.width <= device.height) return { top, right: 0, bottom, left: 0 }
  const side = device.cutout === 'none' ? 0 : top
  return { top: 0, right: side, bottom: Math.min(bottom, 21), left: side }
}

/** Frame drawn around the screen, in device pixels. */
export const BEZEL: Record<Kind, number> = { phone: 14, tablet: 26, screen: 8 }

export function rotate(device: Device): Device {
  return { ...device, width: device.height, height: device.width }
}

export function fitZoom(devices: Device[], width: number, height: number): number {
  const right = Math.max(1, ...devices.map((d) => d.x + d.width))
  const bottom = Math.max(1, ...devices.map((d) => d.y + d.height))
  return clamp(Math.min((width - 40) / right, (height - 70) / bottom), 0.1, 1, 1)
}

export const DEFAULT_WORKSPACE: Workspace = {
  mode: 'browser',
  zoom: 0.6,
  pan: { x: 24, y: 48 },
  focusedId: null,
  compare: false,
  safeAreas: true,
  sync: { navigation: true, scroll: true, input: true },
  devices: [
    { name: 'Móvil', width: 390, height: 844, dpr: 3, mobile: true, id: 'phone', x: 0, y: 0, scheme: 'system', reducedMotion: false, network: 'online' },
    { name: 'Tablet', width: 768, height: 1024, dpr: 2, mobile: true, id: 'tablet', x: 438, y: 0, scheme: 'system', reducedMotion: false, network: 'online' }
  ],
  presets: []
}

export function clamp(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

const oneOf = <T extends string>(value: unknown, options: readonly T[]): T =>
  options.includes(value as T) ? (value as T) : options[0]!

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {}

function parsePreset(value: unknown): Preset {
  const p = record(value)
  return {
    name: typeof p['name'] === 'string' ? p['name'].slice(0, 60) : 'Personalizado',
    width: Math.round(clamp(p['width'], 200, 4000, 390)),
    height: Math.round(clamp(p['height'], 200, 4000, 844)),
    dpr: clamp(p['dpr'], 0.5, 4, 1),
    mobile: p['mobile'] === true,
    ...(CUTOUTS.includes(p['cutout'] as Cutout) && { cutout: p['cutout'] as Cutout })
  }
}

function parseDevice(value: unknown): Device {
  const d = record(value)
  return {
    ...parsePreset(d),
    id: String(d['id'] ?? crypto.randomUUID()),
    x: clamp(d['x'], -20000, 20000, 0),
    y: clamp(d['y'], -20000, 20000, 0),
    scheme: oneOf(d['scheme'], ['system', 'light', 'dark']),
    reducedMotion: d['reducedMotion'] === true,
    network: oneOf(d['network'], ['online', 'slow', 'offline'])
  }
}

/** Validates anything coming from disk or IPC. */
export function parseWorkspace(value: unknown): Workspace {
  if (!value || typeof value !== 'object') return DEFAULT_WORKSPACE
  const w = record(value)
  const pan = record(w['pan'])
  const sync = record(w['sync'])
  const base = DEFAULT_WORKSPACE
  return {
    mode: oneOf(w['mode'], ['browser', 'devices']),
    zoom: clamp(w['zoom'], 0.1, 2, base.zoom),
    pan: { x: clamp(pan['x'], -40000, 40000, base.pan.x), y: clamp(pan['y'], -40000, 40000, base.pan.y) },
    focusedId: typeof w['focusedId'] === 'string' ? w['focusedId'] : null,
    compare: w['compare'] === true,
    safeAreas: w['safeAreas'] !== false,
    sync: { navigation: sync['navigation'] !== false, scroll: sync['scroll'] !== false, input: sync['input'] !== false },
    devices: Array.isArray(w['devices']) ? w['devices'].map(parseDevice) : base.devices,
    presets: Array.isArray(w['presets']) ? w['presets'].map(parsePreset) : []
  }
}
