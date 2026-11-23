import { describe, it, expect } from 'vitest'
import { importDot, exportDot } from './dot.js'

const byLabel = (nodes, label) => nodes.find((n) => n.data.label === label)
const inside = (a, b) =>
  a.position.x >= b.position.x && a.position.y >= b.position.y &&
  a.position.x + a.width <= b.position.x + b.width &&
  a.position.y + a.height <= b.position.y + b.height

describe('importDot (clusters)', () => {
  const src = `digraph G {
    subgraph cluster_cloud {
      label="AWS Cloud"
      subgraph cluster_vpc
      {
        graph [label="VPC"]
        api [label="API"]
        db [label="DB", shape=cylinder]
        api -> db
      }
      queue [label="Queue"]
    }
    subgraph same_rank { rank=same }
    user [label="User"]
    user -> api
    api -> queue
    user -> cluster_cloud
  }`
  const { nodes, edges } = importDot(src)

  it('turns cluster subgraphs into nested frames with their labels', () => {
    const cloud = byLabel(nodes, 'AWS Cloud')
    const vpc = byLabel(nodes, 'VPC')
    expect(cloud.data.isGroup).toBe(true)
    expect(vpc.data.isGroup).toBe(true)
    expect(vpc.data.groupId).toBe(cloud.id)
    expect(nodes.filter((n) => n.data.isGroup)).toHaveLength(2)
  })

  it('assigns members by where they are first mentioned', () => {
    const cloud = byLabel(nodes, 'AWS Cloud')
    const vpc = byLabel(nodes, 'VPC')
    expect(byLabel(nodes, 'API').data.groupId).toBe(vpc.id)
    expect(byLabel(nodes, 'DB').data.groupId).toBe(vpc.id)
    expect(byLabel(nodes, 'Queue').data.groupId).toBe(cloud.id)
    expect(byLabel(nodes, 'User').data.groupId).toBeUndefined()
  })

  it('lays out frames around members and wires cluster edges to the frame', () => {
    const cloud = byLabel(nodes, 'AWS Cloud')
    const vpc = byLabel(nodes, 'VPC')
    expect(inside(vpc, cloud)).toBe(true)
    expect(inside(byLabel(nodes, 'DB'), vpc)).toBe(true)
    expect(edges.some((e) => e.target === cloud.id)).toBe(true)
    expect(nodes.some((n) => /cluster|same_rank/.test(n.data.label))).toBe(false)
  })

  it('round-trips through exportDot', () => {
    const text = exportDot({ nodes, edges })
    expect(text).toMatch(/subgraph "cluster_[^"]+" \{/)
    const again = importDot(text)
    const cloud = byLabel(again.nodes, 'AWS Cloud')
    const vpc = byLabel(again.nodes, 'VPC')
    expect(vpc.data.groupId).toBe(cloud.id)
    expect(byLabel(again.nodes, 'API').data.groupId).toBe(vpc.id)
    expect(byLabel(again.nodes, 'User').data.groupId).toBeUndefined()
    expect(again.edges).toHaveLength(edges.length)
    expect(again.edges.some((e) => e.target === cloud.id)).toBe(true)
  })
})
