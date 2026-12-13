import { describe, expect, it } from 'vitest'
import { cleanProfileName, profileFromArgs } from '../src/shared/profiles'

describe('profile names', () => {
  it('accepts simple names and lowercases them', () => {
    expect(cleanProfileName(' Trabajo ')).toBe('trabajo')
    expect(cleanProfileName('cliente_2-a')).toBe('cliente_2-a')
  })
  it('rejects anything that could leave the profiles folder', () => {
    for (const bad of ['', '../x', 'a/b', 'a\\b', '.', 'con espacio', 'x'.repeat(33)]) expect(cleanProfileName(bad)).toBeNull()
  })
  it('reads the profile from the command line', () => {
    expect(profileFromArgs(['qoinvo', '--profile=Dev'])).toBe('dev')
    expect(profileFromArgs(['qoinvo', '--profile=../../etc'])).toBeNull()
    expect(profileFromArgs(['qoinvo'])).toBeNull()
  })
})
