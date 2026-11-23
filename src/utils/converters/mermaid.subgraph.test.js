import { describe, it, expect } from 'vitest'
import { importMermaid, exportMermaid } from './mermaid.js'

const byLabel = (nodes, label) => nodes.find((n) => n.data.label === label)
const box = (n) => ({ x1: n.position.x, y1: n.position.y, x2: n.position.x + n.width, y2: n.position.y + n.height })
const inside = (inner, outer) => {
  const a = box(inner), b = box(outer)
  return a.x1 >= b.x1 && a.y1 >= b.y1 && a.x2 <= b.x2 && a.y2 <= b.y2
}
const overlaps = (p, q) => {
  const a = box(p), b = box(q)
  return a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2
}

describe('importMermaid (subgraphs)', () => {
  const src = `flowchart LR
    subgraph cloud ["AWS Cloud"]
        direction TB
        subgraph vpc [VPC]
            api["API"] --> db[("DB")]
        end
        queue["Queue"]
    end
    subgraph Client Side
        web["Web"]
    end
    user["User"] --> web
    web --> api
    api --> queue
    web --> cloud`

  const { nodes, edges } = importMermaid(src)

  it('creates a frame per subgraph with the right titles', () => {
    const frames = nodes.filter((n) => n.data.isGroup)
    expect(frames.map((f) => f.data.label).sort()).toEqual(['AWS Cloud', 'Client Side', 'VPC'])
    for (const f of frames) expect(f.data.shapeType).toBe('group')
  })

  it('assigns members, including nested subgraphs', () => {
    const cloud = byLabel(nodes, 'AWS Cloud')
    const vpc = byLabel(nodes, 'VPC')
    expect(vpc.data.groupId).toBe(cloud.id)
    expect(byLabel(nodes, 'API').data.groupId).toBe(vpc.id)
    expect(byLabel(nodes, 'DB').data.groupId).toBe(vpc.id)
    expect(byLabel(nodes, 'Queue').data.groupId).toBe(cloud.id)
    expect(byLabel(nodes, 'Web').data.groupId).toBe(byLabel(nodes, 'Client Side').id)
    expect(byLabel(nodes, 'User').data.groupId).toBeUndefined()
  })

  it('does not turn `end` or `direction` into nodes', () => {
    expect(nodes.some((n) => /^(end|direction)/i.test(n.data.label))).toBe(false)
    expect(nodes).toHaveLength(8) // 3 frames + API, DB, Queue, Web, User
  })

  it('connects edges that target a subgraph to its frame', () => {
    const cloud = byLabel(nodes, 'AWS Cloud')
    expect(edges.some((e) => e.target === cloud.id && e.source === byLabel(nodes, 'Web').id)).toBe(true)
  })

  it('lays frames out around their members without overlapping siblings', () => {
    const cloud = byLabel(nodes, 'AWS Cloud')
    const vpc = byLabel(nodes, 'VPC')
    const client = byLabel(nodes, 'Client Side')
    expect(inside(vpc, cloud)).toBe(true)
    expect(inside(byLabel(nodes, 'API'), vpc)).toBe(true)
    expect(inside(byLabel(nodes, 'DB'), vpc)).toBe(true)
    expect(inside(byLabel(nodes, 'Queue'), cloud)).toBe(true)
    expect(inside(byLabel(nodes, 'Web'), client)).toBe(true)
    expect(overlaps(cloud, client)).toBe(false)
    expect(overlaps(byLabel(nodes, 'User'), cloud)).toBe(false)
    expect(overlaps(byLabel(nodes, 'User'), client)).toBe(false)
  })

  it('keeps frames beneath their contents', () => {
    const cloud = byLabel(nodes, 'AWS Cloud')
    const vpc = byLabel(nodes, 'VPC')
    expect(cloud.zIndex).toBeLessThan(vpc.zIndex)
    expect(vpc.zIndex).toBeLessThan(byLabel(nodes, 'API').zIndex)
  })

  it('accepts the id["title"] form without a space and an empty header', () => {
    const r = importMermaid('flowchart TD\n  subgraph s1["One"]\n    a --> b\n  end\n  subgraph\n    c\n  end')
    expect(byLabel(r.nodes, 'One').data.isGroup).toBe(true)
    const anon = r.nodes.find((n) => n.data.isGroup && n.data.label === '')
    expect(byLabel(r.nodes, 'c').data.groupId).toBe(anon.id)
  })
})

describe('exportMermaid (subgraphs)', () => {
  it('round-trips groups through Mermaid', () => {
    const first = importMermaid(`flowchart LR
      subgraph outer ["Outer"]
        subgraph inner ["Inner"]
          a["A"]
        end
        b["B"]
      end
      a --> b
      c["C"] --> outer`)
    const text = exportMermaid(first)
    expect(text).toMatch(/subgraph \w+ \["Outer"\]/)
    expect(text).toMatch(/subgraph \w+ \["Inner"\]/)
    expect(text.match(/^\s*end$/gm)).toHaveLength(2)

    const { nodes, edges } = importMermaid(text)
    const outer = byLabel(nodes, 'Outer')
    const inner = byLabel(nodes, 'Inner')
    expect(inner.data.groupId).toBe(outer.id)
    expect(byLabel(nodes, 'A').data.groupId).toBe(inner.id)
    expect(byLabel(nodes, 'B').data.groupId).toBe(outer.id)
    expect(byLabel(nodes, 'C').data.groupId).toBeUndefined()
    expect(edges).toHaveLength(2)
    expect(edges.some((e) => e.target === outer.id)).toBe(true)
  })
})
