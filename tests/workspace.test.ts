import { describe, expect, test } from 'vitest'
import { DEFAULT_WORKSPACE, createDevice, fitZoom, parseWorkspace, rotate, safeArea } from '../src/shared/workspace'

describe('workspace', () => {
  test('rotate swaps sides without mutating', () => {
    const device = createDevice({ name: 'P', width: 390, height: 844, dpr: 3, mobile: true }, [])
    expect(rotate(device)).toMatchObject({ width: 844, height: 390 })
    expect(device.width).toBe(390)
  })

  test('new devices are placed to the right with unique ids', () => {
    const preset = { name: 'P', width: 390, height: 844, dpr: 3, mobile: true, cutout: 'notch' as const }
    expect(safeArea(preset).top).toBe(47)
    expect(parseWorkspace({ presets: [preset, { ...preset, cutout: 'x' }] }).presets.map((p) => p.cutout)).toEqual(['notch', undefined])
    const first = createDevice(preset, [])
    const second = createDevice(preset, [first])
    expect(second.id).not.toBe(first.id)
    expect(second.x).toBeGreaterThan(first.x + first.width)
  })

  test('garbage from disk falls back to defaults', () => {
    expect(parseWorkspace(null)).toEqual(DEFAULT_WORKSPACE)
    expect(parseWorkspace('x')).toEqual(DEFAULT_WORKSPACE)
  })

  test('out of range values are clamped and unknown enums reset', () => {
    const parsed = parseWorkspace({
      zoom: 99,
      devices: [{ id: 'a', width: -5, height: 1e9, dpr: 'x', network: 'warp', scheme: 'dark' }]
    })
    expect(parsed.zoom).toBe(2)
    expect(parsed.devices[0]).toMatchObject({ width: 200, height: 4000, dpr: 1, network: 'online', scheme: 'dark' })
  })

  test('fitZoom shows all devices and never enlarges', () => {
    const devices = parseWorkspace({ devices: [{ id: 'a', width: 1000, height: 500, x: 0, y: 0 }] }).devices
    expect(fitZoom(devices, 540, 2000)).toBeCloseTo(0.5, 1)
    expect(fitZoom(devices, 5000, 5000)).toBe(1)
  })
})
