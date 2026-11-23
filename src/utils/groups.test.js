import { describe, it, expect } from 'vitest'
import {
  groupNodes,
  ungroupNodes,
  groupDragChanges,
  reassignMembership,
  layerNodesForRender,
  layerEdgesForRender,
  getDescendantIds,
  cloneNodes,
  dropDanglingGroupIds,
  findContainerAt,
  removeFromGroup,
  fitFramesToContents,
  GROUP_PADDING,
  GROUP_TITLE_HEIGHT,
} from './groups.js'

function node(id, x, y, w = 100, h = 60, data = {}, extra = {}) {
  return { id, type: 'shape', position: { x, y }, width: w, height: h, data: { shapeType: 'rect', label: id, ...data }, ...extra }
}
const frame = (id, x, y, w, h, data = {}, extra = {}) =>
  node(id, x, y, w, h, { shapeType: 'group', isGroup: true, ...data }, { zIndex: -1, ...extra })
const byId = (nodes) => Object.fromEntries(nodes.map((n) => [n.id, n]))

describe('groupNodes', () => {
  it('wraps the selection in a new frame with room for the title', () => {
    const nodes = [node('a', 0, 0), node('b', 200, 100)]
    const { nodes: out, groupId } = groupNodes(nodes, new Set(['a', 'b']))
    const m = byId(out)
    const g = m[groupId]
    expect(g.data.isGroup).toBe(true)
    expect(g.data.shapeType).toBe('group')
    expect(g.position).toEqual({ x: -GROUP_PADDING, y: -GROUP_PADDING - GROUP_TITLE_HEIGHT })
    expect(g.width).toBe(300 + GROUP_PADDING * 2)
    expect(g.height).toBe(160 + GROUP_PADDING * 2 + GROUP_TITLE_HEIGHT)
    expect(m.a.data.groupId).toBe(groupId)
    expect(m.b.data.groupId).toBe(groupId)
    // The frame is the only thing selected afterwards, and sits beneath its members.
    expect(out.filter((n) => n.selected).map((n) => n.id)).toEqual([groupId])
    expect(g.zIndex).toBeLessThan(0)
    expect(out.indexOf(g)).toBeLessThan(out.indexOf(m.a))
  })

  it('turns an enclosing shape into the container (draw.io style)', () => {
    const nodes = [node('big', 0, 0, 500, 400), node('a', 50, 50), node('b', 200, 200)]
    const { nodes: out, groupId } = groupNodes(nodes, new Set(['big', 'a', 'b']))
    expect(groupId).toBe('big')
    expect(out).toHaveLength(3)
    const m = byId(out)
    expect(m.big.data.isGroup).toBe(true)
    expect(m.big.data.groupId).toBeUndefined()
    expect(m.a.data.groupId).toBe('big')
    expect(m.b.data.groupId).toBe('big')
  })

  it('nests the new group inside the group its selection lives in', () => {
    const nodes = [frame('outer', 0, 0, 800, 600), node('a', 50, 50, 100, 60, { groupId: 'outer' }), node('b', 300, 50, 100, 60, { groupId: 'outer' })]
    const { nodes: out, groupId } = groupNodes(nodes, new Set(['a', 'b']))
    const m = byId(out)
    expect(m[groupId].data.groupId).toBe('outer')
    expect(m.a.data.groupId).toBe(groupId)
  })

  it('keeps already-grouped contents with their selected frame', () => {
    const nodes = [frame('g1', 0, 0, 300, 200), node('a', 20, 50, 100, 60, { groupId: 'g1' }), node('b', 500, 0)]
    // Box-select picks up the frame and its member; the member must stay in g1.
    const { nodes: out, groupId } = groupNodes(nodes, new Set(['g1', 'a', 'b']))
    const m = byId(out)
    expect(m.a.data.groupId).toBe('g1')
    expect(m.g1.data.groupId).toBe(groupId)
    expect(m.b.data.groupId).toBe(groupId)
  })

  it('returns null for an empty selection', () => {
    expect(groupNodes([node('a', 0, 0)], new Set())).toBeNull()
  })
})

describe('ungroupNodes', () => {
  it('removes a frame, keeps its contents, and drops edges to the frame', () => {
    const nodes = [frame('g', 0, 0, 400, 300), node('a', 20, 50, 100, 60, { groupId: 'g' }), node('x', 600, 0)]
    const edges = [{ id: 'e1', source: 'x', target: 'g' }, { id: 'e2', source: 'x', target: 'a' }]
    const out = ungroupNodes(nodes, edges, new Set(['g']))
    expect(out.nodes.map((n) => n.id)).toEqual(['a', 'x'])
    expect(out.nodes[0].data.groupId).toBeUndefined()
    expect(out.edges.map((e) => e.id)).toEqual(['e2'])
  })

  it('moves members up to the parent group', () => {
    const nodes = [
      frame('outer', 0, 0, 800, 600),
      frame('inner', 20, 40, 400, 300, { groupId: 'outer' }),
      node('a', 50, 100, 100, 60, { groupId: 'inner' }),
    ]
    const out = ungroupNodes(nodes, [], new Set(['inner']))
    expect(byId(out.nodes).a.data.groupId).toBe('outer')
  })

  it('keeps a plain shape that was acting as a container', () => {
    const nodes = [node('big', 0, 0, 500, 400, { isGroup: true }), node('a', 50, 50, 100, 60, { groupId: 'big' })]
    const out = ungroupNodes(nodes, [], new Set(['big']))
    const m = byId(out.nodes)
    expect(m.big.data.isGroup).toBeUndefined()
    expect(m.a.data.groupId).toBeUndefined()
  })

  it('returns null when no group is selected', () => {
    expect(ungroupNodes([node('a', 0, 0)], [], new Set(['a']))).toBeNull()
  })
})

describe('groupDragChanges', () => {
  const nodes = [
    frame('g', 0, 0, 400, 300),
    frame('inner', 20, 40, 200, 150, { groupId: 'g' }),
    node('a', 40, 80, 100, 60, { groupId: 'inner' }),
    node('b', 250, 80, 100, 60, { groupId: 'g' }),
    node('out', 600, 0),
  ]

  it('moves every descendant by the frame delta', () => {
    const extra = groupDragChanges([{ id: 'g', type: 'position', position: { x: 10, y: 5 }, dragging: true }], nodes)
    const m = Object.fromEntries(extra.map((c) => [c.id, c]))
    expect(Object.keys(m).sort()).toEqual(['a', 'b', 'inner'])
    expect(m.a.position).toEqual({ x: 50, y: 85 })
    expect(m.inner.position).toEqual({ x: 30, y: 45 })
    expect(m.b.dragging).toBe(true)
  })

  it('does not double-move descendants that are part of the drag', () => {
    const extra = groupDragChanges([
      { id: 'g', type: 'position', position: { x: 10, y: 0 }, dragging: true },
      { id: 'b', type: 'position', position: { x: 260, y: 80 }, dragging: true },
    ], nodes)
    expect(extra.map((c) => c.id).sort()).toEqual(['a', 'inner'])
  })

  it('ignores resize position changes (no dragging flag)', () => {
    expect(groupDragChanges([{ id: 'g', type: 'position', position: { x: 10, y: 10 } }], nodes)).toEqual([])
  })
})

describe('reassignMembership', () => {
  it('joins the innermost frame under the dropped node', () => {
    const nodes = [
      frame('outer', 0, 0, 800, 600),
      frame('inner', 400, 100, 300, 300, { groupId: 'outer' }),
      node('a', 450, 200),          // centre inside inner
    ]
    expect(byId(reassignMembership(nodes, new Set(['a']))).a.data.groupId).toBe('inner')
  })

  it('never removes a member dragged out: the frame refits to follow it', () => {
    const nodes = [
      frame('g', 0, 0, 300, 200),
      node('a', 30, 70, 100, 60, { groupId: 'g' }),
      node('b', 1000, 900, 100, 60, { groupId: 'g' }), // dragged far out
    ]
    const m = byId(reassignMembership(nodes, new Set(['b'])))
    expect(m.b.data.groupId).toBe('g')
    expect(m.g.position).toEqual({ x: 30 - GROUP_PADDING, y: 70 - GROUP_PADDING - GROUP_TITLE_HEIGHT })
    expect(m.g.width).toBe(1100 - 30 + GROUP_PADDING * 2)
    expect(m.g.height).toBe(960 - 70 + GROUP_PADDING * 2 + GROUP_TITLE_HEIGHT)
  })

  it('shrinks the frame when a member moves back in', () => {
    const nodes = [
      frame('g', 0, 0, 1200, 1000), // left big by an earlier drag
      node('a', 30, 70, 100, 60, { groupId: 'g' }),
      node('b', 160, 70, 100, 60, { groupId: 'g' }), // dropped back next to a
    ]
    const m = byId(reassignMembership(nodes, new Set(['b'])))
    expect(m.g.position).toEqual({ x: 30 - GROUP_PADDING, y: 70 - GROUP_PADDING - GROUP_TITLE_HEIGHT })
    expect(m.g.width).toBe(260 - 30 + GROUP_PADDING * 2)
    expect(m.g.height).toBe(60 + GROUP_PADDING * 2 + GROUP_TITLE_HEIGHT)
  })

  it('makes room for a multi-line frame title', () => {
    const nodes = [frame('g', 0, 0, 300, 200, { label: 'one\ntwo\nthree', fontSize: 13 }), node('a', 30, 100, 100, 60, { groupId: 'g' })]
    const m = byId(fitFramesToContents(nodes, ['g']))
    expect(m.g.position.y).toBe(100 - GROUP_PADDING - Math.ceil(3 * 13 * 1.35 + 12))
  })

  it('leaves an empty frame alone', () => {
    const nodes = [frame('g', 0, 0, 300, 200)]
    expect(fitFramesToContents(nodes, ['g'])).toBe(nodes)
  })

  it('removeFromGroup only changes membership (the store then refits the frame)', () => {
    const nodes = [frame('g', 0, 0, 300, 200), node('a', 20, 50, 100, 60, { groupId: 'g' })]
    const m = byId(removeFromGroup(nodes, new Set(['a'])))
    expect(m.a.data.groupId).toBeUndefined()
    expect(m.g).toBe(nodes[0])
  })

  it('keeps a member whose centre is outside its frame', () => {
    const nodes = [frame('g', 0, 0, 300, 200), node('a', 250, 50, 100, 60, { groupId: 'g' })] // centre at x=300 edge+
    const moved = [nodes[0], { ...nodes[1], position: { x: 270, y: 50 } }] // centre x=320, outside
    const m = byId(reassignMembership(moved, new Set(['a'])))
    expect(m.a.data.groupId).toBe('g')
    expect(m.g.position.x + m.g.width).toBe(270 + 100 + GROUP_PADDING) // frame follows it
  })

  it('keeps an overlapping member in its own frame rather than the parent frame', () => {
    const nodes = [
      frame('outer', 0, 0, 1000, 800),
      frame('inner', 100, 100, 300, 300, { groupId: 'outer' }),
      node('a', 380, 200, 100, 60, { groupId: 'inner' }), // centre x=430: outside inner, inside outer
    ]
    const m = byId(reassignMembership(nodes, new Set(['a'])))
    expect(m.a.data.groupId).toBe('inner')
  })

  it('moves a member to another group when its centre is dropped there', () => {
    const nodes = [
      frame('g1', 0, 0, 300, 300),
      frame('g2', 320, 0, 300, 300),
      node('a', 280, 100, 100, 60, { groupId: 'g1' }), // overlaps g1, centre in g2
    ]
    expect(byId(reassignMembership(nodes, new Set(['a']))).a.data.groupId).toBe('g2')
  })

  it('leaves contents alone when their frame is the thing being dropped', () => {
    const nodes = [frame('g', 0, 0, 300, 300), node('a', 900, 900, 100, 60, { groupId: 'g' })]
    const m = byId(reassignMembership(nodes, new Set(['g', 'a'])))
    expect(m.a.data.groupId).toBe('g')
  })

  it('fits the frame and its parent frames around a dropped member', () => {
    const nodes = [
      frame('outer', 0, 0, 500, 400),
      frame('inner', 40, 80, 300, 200, { groupId: 'outer' }),
      node('a', 280, 150, 100, 60), // centre inside inner, right edge sticks out
    ]
    const m = byId(reassignMembership(nodes, new Set(['a'])))
    expect(m.a.data.groupId).toBe('inner')
    const inner = { x: 280 - GROUP_PADDING, y: 150 - GROUP_PADDING - GROUP_TITLE_HEIGHT }
    expect(m.inner.position).toEqual(inner)
    expect(m.inner.width).toBe(100 + GROUP_PADDING * 2)
    expect(m.inner.height).toBe(60 + GROUP_PADDING * 2 + GROUP_TITLE_HEIGHT)
    // outer wraps inner, its only member
    expect(m.outer.position).toEqual({ x: inner.x - GROUP_PADDING, y: inner.y - GROUP_PADDING - GROUP_TITLE_HEIGHT })
    expect(m.outer.width).toBe(m.inner.width + GROUP_PADDING * 2)
  })

  it('never puts a frame inside its own descendant', () => {
    const nodes = [frame('g', 0, 0, 300, 300), frame('child', 10, 40, 280, 250, { groupId: 'g' })]
    expect(findContainerAt(nodes, nodes[0])).toBeNull()
  })
})

describe('render layering', () => {
  it('does not change stacking when things are selected', () => {
    const nodes = [frame('g', 0, 0, 300, 300, {}, { selected: true }), node('a', 10, 40, 100, 60, { groupId: 'g' }, { selected: true })]
    const out = byId(layerNodesForRender(nodes))
    expect(out.g.zIndex).toBe(-1)
    expect(out.a).toBe(nodes[1])
  })

  it('lifts members above a frame that was brought to the front', () => {
    const nodes = [frame('g', 0, 0, 300, 300, {}, { zIndex: 5 }), node('a', 10, 40, 100, 60, { groupId: 'g' })]
    const out = byId(layerNodesForRender(nodes))
    expect(out.a.zIndex).toBe(6)
    const edges = layerEdgesForRender([{ id: 'e', source: 'a', target: 'a' }], Object.values(out))
    expect(edges[0].zIndex).toBe(6)
  })

  it('returns the same arrays when there are no groups', () => {
    const nodes = [node('a', 0, 0)]
    const edges = [{ id: 'e', source: 'a', target: 'a' }]
    expect(layerNodesForRender(nodes)).toBe(nodes)
    expect(layerEdgesForRender(edges, nodes)).toBe(edges)
  })
})

describe('copying', () => {
  it('remaps membership inside the copied set and keeps it outside', () => {
    const nodes = [frame('g', 0, 0, 300, 300), node('a', 10, 40, 100, 60, { groupId: 'g' })]
    const idMap = {}
    const copies = byId(cloneNodes(nodes, idMap))
    expect(copies[idMap.a].data.groupId).toBe(idMap.g)
    const onlyMember = cloneNodes([nodes[1]], {})
    expect(onlyMember[0].data.groupId).toBe('g')
  })

  it('drops references to frames that no longer exist', () => {
    const out = dropDanglingGroupIds([node('a', 0, 0, 100, 60, { groupId: 'gone' })])
    expect(out[0].data.groupId).toBeUndefined()
  })

  it('finds all descendants', () => {
    const nodes = [frame('g', 0, 0, 1, 1), frame('h', 0, 0, 1, 1, { groupId: 'g' }), node('a', 0, 0, 1, 1, { groupId: 'h' })]
    expect([...getDescendantIds(nodes, ['g'])].sort()).toEqual(['a', 'h'])
  })
})
