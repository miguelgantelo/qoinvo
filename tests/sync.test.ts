import { describe, expect, it } from 'vitest'
import { seal, unseal } from '../src/main/sync'

const marks = [{ url: 'https://a.example/', title: 'A' }, { url: 'https://b.example/x', title: 'B' }]

describe('bookmark sync file', () => {
  it('round-trips with the same passphrase and hides the content', () => {
    const file = seal(marks, 'correct horse')
    expect(file).not.toContain('a.example')
    expect(unseal(file, 'correct horse')).toEqual(marks)
  })

  it('rejects a wrong passphrase, tampering and foreign files', () => {
    const file = seal(marks, 'correct horse')
    expect(() => unseal(file, 'wrong horse')).toThrow()
    const tampered = JSON.parse(file) as { data: string }
    tampered.data = Buffer.from('x'.repeat(40)).toString('base64')
    expect(() => unseal(JSON.stringify(tampered), 'correct horse')).toThrow()
    expect(() => unseal('not json', 'correct horse')).toThrow()
  })

  it('drops entries that are not http(s) links', () => {
    const file = seal([...marks, { url: 'javascript:alert(1)', title: 'x' }], 'correct horse')
    expect(unseal(file, 'correct horse')).toEqual(marks)
  })
})
