import { GROUP_PADDING, GROUP_TITLE_HEIGHT } from '../groups.js'

/**
 * BFS layer index for every node (left → right).
 *
 * @param {object[]} nodes
 * @param {object[]} edges
 * @returns {Map<string, number>}
 */
function computeLayers(nodes, edges) {
  // Build adjacency — only for nodes that actually appear in edges
  const inCount = new Map()
  const outgoing = new Map()
  const connectedIds = new Set()
  for (const n of nodes) {
    inCount.set(n.id, 0)
    outgoing.set(n.id, new Set())
  }
  for (const e of edges) {
    if (inCount.has(e.target) && outgoing.has(e.source)) {
      inCount.set(e.target, (inCount.get(e.target) || 0) + 1)
      outgoing.get(e.source).add(e.target)
      connectedIds.add(e.source)
      connectedIds.add(e.target)
    }
  }

  // Truly isolated nodes (appear in no edge) → place after the connected graph
  const isolatedNodes = nodes.filter(n => !connectedIds.has(n.id))

  // Find roots among connected nodes only; fallback to first connected node if pure cycle
  let roots = nodes.filter(n => connectedIds.has(n.id) && inCount.get(n.id) === 0)
  if (!roots.length && connectedIds.size > 0) {
    roots = [nodes.find(n => connectedIds.has(n.id))]
  }

  // BFS layering
  const layer = new Map()
  const queue = roots.map(n => [n.id, 0])
  const visited = new Set()

  while (queue.length) {
    const [id, depth] = queue.shift()
    if (visited.has(id)) continue
    visited.add(id)
    layer.set(id, depth)
    for (const tgt of (outgoing.get(id) || [])) {
      if (!visited.has(tgt)) queue.push([tgt, depth + 1])
    }
  }

  // Unreached connected nodes (in a sub-cycle not reached from roots)
  const maxConnectedLayer = layer.size ? Math.max(...layer.values()) : -1
  let nextLayer = maxConnectedLayer + 1
  for (const n of nodes) {
    if (connectedIds.has(n.id) && !layer.has(n.id)) {
      layer.set(n.id, nextLayer++)
    }
  }

  // Truly isolated nodes get their own column(s) after all connected nodes
  const maxLayer = layer.size ? Math.max(...layer.values()) : -1
  let isolatedLayer = maxLayer + 1
  for (const n of isolatedNodes) {
    layer.set(n.id, isolatedLayer++)
  }
  return layer
}

/**
 * BFS-based layered auto-layout for imported diagrams.
 * Mutates node.position in-place (and frame sizes, when groups are present).
 *
 * @param {object[]} nodes
 * @param {object[]} edges
 * @param {{ xGap?: number, yGap?: number }} options
 */
export function applyAutoLayout(nodes, edges, { xGap = 220, yGap = 140 } = {}) {
  if (!nodes.length) return
  if (nodes.some(n => n.data?.isGroup)) {
    applyGroupedLayout(nodes, edges, { xGap, yGap })
    return
  }

  const layer = computeLayers(nodes, edges)

  // Group nodes by layer, preserve insertion order within layer
  const layerNodes = new Map()
  for (const n of nodes) {
    const l = layer.get(n.id)
    if (!layerNodes.has(l)) layerNodes.set(l, [])
    layerNodes.get(l).push(n.id)
  }

  // Assign positions, centered vertically per layer
  const nodeById = new Map(nodes.map(n => [n.id, n]))
  for (const [l, ids] of layerNodes) {
    const count = ids.length
    ids.forEach((id, i) => {
      const n = nodeById.get(id)
      n.position = {
        x: l * xGap,
        y: i * yGap - ((count - 1) * yGap) / 2,
      }
    })
  }
}

const GROUP_GAP = 40      // vertical gap between sibling bands
const EMPTY_GROUP_W = 200
const EMPTY_GROUP_H = 60

/**
 * Layout for diagrams with group frames (e.g. Mermaid subgraphs).
 *
 * Columns still come from the BFS layers of the leaf shapes, but every group
 * gets its own horizontal band: the ungrouped shapes first, then each group
 * in order, nested groups inside their parent's band. Frames are then sized
 * around their contents, so sibling frames never overlap.
 */
function applyGroupedLayout(nodes, edges, { xGap, yGap }) {
  const frames = nodes.filter(n => n.data?.isGroup)
  const leaves = nodes.filter(n => !n.data?.isGroup)
  const frameById = new Map(frames.map(f => [f.id, f]))
  const leafIds = new Set(leaves.map(n => n.id))
  const layer = computeLayers(leaves, edges.filter(e => leafIds.has(e.source) && leafIds.has(e.target)))

  const keyOf = (n) => {
    const g = n.data?.groupId
    return g && frameById.has(g) && g !== n.id ? g : null
  }
  const lanes = new Map()       // container id (null = root) → leaves
  const childFrames = new Map() // container id (null = root) → frames
  const push = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v) }
  for (const n of leaves) push(lanes, keyOf(n), n)
  for (const f of frames) push(childFrames, keyOf(f), f)

  let cursorY = 0
  const placed = new Set()

  const placeLane = (ls) => {
    const perLayer = new Map()
    let maxH = 0
    for (const n of ls) {
      const l = layer.get(n.id) ?? 0
      const row = perLayer.get(l) || 0
      perLayer.set(l, row + 1)
      n.position = { x: l * xGap, y: cursorY + row * yGap }
      maxH = Math.max(maxH, n.height || 80)
    }
    const rows = Math.max(...perLayer.values())
    cursorY += (rows - 1) * yGap + maxH
  }

  const placeBlock = (key) => {
    let first = true
    const gap = () => { if (!first) cursorY += GROUP_GAP; first = false }
    const ls = lanes.get(key) || []
    if (ls.length) { gap(); placeLane(ls) }
    for (const f of childFrames.get(key) || []) {
      if (placed.has(f.id)) continue
      gap()
      placeFrame(f)
    }
  }

  const placeFrame = (f) => {
    placed.add(f.id)
    const top = cursorY
    cursorY += GROUP_TITLE_HEIGHT + GROUP_PADDING
    const before = cursorY
    placeBlock(f.id)
    if (cursorY === before) cursorY += EMPTY_GROUP_H
    cursorY += GROUP_PADDING

    const contents = [...(lanes.get(f.id) || []), ...(childFrames.get(f.id) || []).filter(c => placed.has(c.id))]
    let minX = 0
    let maxX = EMPTY_GROUP_W
    if (contents.length) {
      minX = Math.min(...contents.map(n => n.position.x)) - GROUP_PADDING
      maxX = Math.max(...contents.map(n => n.position.x + (n.width || 160))) + GROUP_PADDING
    }
    f.position = { x: minX, y: top }
    f.width = maxX - minX
    f.height = cursorY - top
  }

  placeBlock(null)
  // Frames caught in a membership cycle are unreachable from the root.
  for (const f of frames) if (!placed.has(f.id)) { cursorY += GROUP_GAP; placeFrame(f) }
}
