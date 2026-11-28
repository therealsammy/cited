import { describe, expect, it } from 'vitest'
import { domainsInText, hostMatches, InputError, normalizeDomain } from '../src/domain'

describe('normalizeDomain', () => {
  it('strips scheme, www, path and case', () => {
    expect(normalizeDomain('https://www.Example.com/about?x=1')).toBe('example.com')
    expect(normalizeDomain('  shop.example.co.uk ')).toBe('shop.example.co.uk')
    expect(normalizeDomain('example.com.')).toBe('example.com')
  })
  it('rejects things that are not domains', () => {
    for (const bad of ['', 'localhost', 'not a domain', '127.0.0.1', '-bad-.com', 'http://']) {
      expect(() => normalizeDomain(bad), bad).toThrow(InputError)
    }
  })
})

describe('hostMatches', () => {
  it('matches the domain and its subdomains only', () => {
    expect(hostMatches('example.com', 'example.com')).toBe(true)
    expect(hostMatches('www.example.com', 'example.com')).toBe(true)
    expect(hostMatches('blog.example.com', 'example.com')).toBe(true)
    expect(hostMatches('notexample.com', 'example.com')).toBe(false)
    expect(hostMatches('example.com.evil.io', 'example.com')).toBe(false)
  })
})

describe('domainsInText', () => {
  it('finds domains in prose and ignores look-alikes', () => {
    const text = 'Try www.Example.com or docs.astro.build, e.g. Node.js users like vercel.com. Also vercel.com again.'
    expect(domainsInText(text)).toEqual(['example.com', 'vercel.com'])
  })
})
