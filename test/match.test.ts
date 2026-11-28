import { describe, expect, it } from 'vitest'
import { judge } from '../src/match'

const src = (host: string, path = '') => ({ url: `https://${host}/${path}`, title: host, host: host.replace(/^www\./, '') })

describe('judge', () => {
  it('finds a citation and its rank among distinct hosts', () => {
    const v = judge(
      { text: 'Here are some options.', sources: [src('a.com'), src('a.com', 'x'), src('b.org'), src('blog.example.com')] },
      'example.com',
      [],
    )
    expect(v).toMatchObject({ cited: true, position: 3, mentioned: false })
  })

  it('counts a brand name or the domain in the text as a mention', () => {
    expect(judge({ text: 'People like Code with Sammy for this.', sources: [] }, 'codewithsammy.com', ['Code with Sammy']).mentioned).toBe(true)
    expect(judge({ text: 'See www.codewithsammy.com.', sources: [] }, 'codewithsammy.com', []).mentioned).toBe(true)
    expect(judge({ text: 'See notcodewithsammy.com or codewithsammy.com.au', sources: [] }, 'codewithsammy.com', []).mentioned).toBe(false)
  })

  it('reports neither when the domain is absent, with an excerpt from the start', () => {
    const v = judge({ text: 'Nothing about you here. '.repeat(30), sources: [src('other.com')] }, 'example.com', ['Example'])
    expect(v.cited).toBe(false)
    expect(v.position).toBeNull()
    expect(v.mentioned).toBe(false)
    expect(v.excerpt.length).toBeLessThanOrEqual(241)
    expect(v.excerpt.startsWith('Nothing')).toBe(true)
  })

  it('centres the excerpt on the first mention', () => {
    const text = `${'Filler sentence here. '.repeat(20)}The best pick is Example for teams. ${'More filler. '.repeat(20)}`
    expect(judge({ text, sources: [] }, 'example.com', ['Example']).excerpt).toContain('The best pick is Example')
  })

  it('dedupes sources by URL', () => {
    expect(judge({ text: 'x', sources: [src('a.com'), src('a.com')] }, 'example.com', []).sources).toHaveLength(1)
  })
})
