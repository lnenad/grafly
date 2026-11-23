/**
 * groups.js — pure helpers for grouping nodes under a frame ("container").
 *
 * Model (flat, absolute positions — no React Flow `parentId`):
 *   - A container is any node with `data.isGroup === true`. The dedicated
 *     `group` shape is a labeled frame, but any shape can become a container
 *     (e.g. draw.io-style: draw a big rect around shapes, select all, Group).
 *   - A member points at its container with `data.groupId`. Containers can be
 *     members of other containers, so groups nest.
 *   - All positions stay absolute, so alignment, export, the URL codec and the
 *     importers keep working unchanged. Moving a container moves its
 *     descendants via `groupDragChanges`.
 */

import { BASIC_SHAPES } from '../data/basicShapes.js'

export const GROUP_PADDING = 24
export const GROUP_TITLE_HEIGHT = 32

const nodeW = (n) => n.measured?.width  ?? n.width  ?? 160
const nodeH = (n) => n.measured?.height ?? n.height ?? 80

export const isGroupNode = (n) => n?.data?.isGroup === true

function newNodeId() {
  return `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
}

function rectOf(n) {
  return { x: n.position.x, y: n.position.y, w: nodeW(n), h: nodeH(n) }
}

function containsRect(outer, inner) {
  return inner.x >= outer.x && inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
}

function childrenIndex(nodes) {
  const children = new Map()
  for (const n of nodes) {
    const g = n.data?.groupId
    if (!g) continue
    if (!children.has(g)) children.set(g, [])
    children.get(g).push(n.id)
  }
  return children
}

/** Ids of every node nested (at any depth) under the given container ids. */
export function getDescendantIds(nodes, groupIds) {
  const children = childrenIndex(nodes)
  const out = new Set()
  const stack = [...groupIds]
  while (stack.length) {
    const id = stack.pop()
    for (const c of children.get(id) || []) {
      if (out.has(c)) continue
      out.add(c)
      stack.push(c)
    }
  }
  return out
}

/** The given ids plus all descendants of any containers among them. */
export function expandWithDescendants(nodes, ids) {
  const set = new Set(ids)
  for (const d of getDescendantIds(nodes, [...set])) set.add(d)
  return set
}

/** Ids of the ancestors of a node, innermost first. Cycle-safe. */
function ancestorIds(byId, node) {
  const out = []
  const seen = new Set([node.id])
  let g = node.data?.groupId
  while (g && !seen.has(g) && byId.has(g)) {
    out.push(g)
    seen.add(g)
    g = byId.get(g).data?.groupId
  }
  return out
}

/**
 * The innermost container whose box contains the center of `node`, skipping
 * the node itself and its descendants (a container can't join its own child).
 */
export function findContainerAt(nodes, node) {
  const excluded = expandWithDescendants(nodes, [node.id])
  const cx = node.position.x + nodeW(node) / 2
  const cy = node.position.y + nodeH(node) / 2
  let best = null
  let bestArea = Infinity
  for (const g of nodes) {
    if (!isGroupNode(g) || excluded.has(g.id)) continue
    const r = rectOf(g)
    if (cx < r.x || cx > r.x + r.w || cy < r.y || cy > r.y + r.h) continue
    const area = r.w * r.h
    if (area < bestArea) { best = g; bestArea = area }
  }
  return best
}

function withGroupId(node, groupId) {
  if ((node.data?.groupId || undefined) === (groupId || undefined)) return node
  const data = { ...node.data }
  if (groupId) data.groupId = groupId
  else delete data.groupId
  return { ...node, data }
}

/**
 * Group the selected nodes. Returns `{ nodes, groupId }`, or null when there
 * is nothing to group.
 *
 * If one selected node's box encloses all the others, that node becomes the
 * container (the draw.io gesture); otherwise a new frame is created around the
 * selection. The selection ends up being just the container.
 */
export function groupNodes(nodes, selectedIds) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const selected = new Set([...selectedIds].filter((id) => byId.has(id)))
  // Nodes whose ancestor is also selected come along with that ancestor.
  const top = [...selected]
    .map((id) => byId.get(id))
    .filter((n) => !ancestorIds(byId, n).some((a) => selected.has(a)))
  if (!top.length) return null

  // The new group nests where the selection lives, if it all shares a parent.
  const parents = new Set(top.map((n) => n.data?.groupId || null))
  const parentId = parents.size === 1 ? [...parents][0] : null

  let container = null
  if (top.length > 1) {
    container = top.find((c) => top.every((o) => o === c || containsRect(rectOf(c), rectOf(o))))
  }
  const members = top.filter((n) => n !== container)
  const memberIds = new Set(members.map((n) => n.id))

  // Keep the frame beneath everything it will hold.
  const contentIds = expandWithDescendants(nodes, memberIds)
  const minZ = Math.min(0, ...[...contentIds].map((id) => byId.get(id).zIndex || 0))

  let groupId
  let next
  if (container) {
    groupId = container.id
    next = nodes.map((n) => {
      if (n.id === groupId) {
        return {
          ...n,
          zIndex: Math.min(n.zIndex || 0, minZ - 1),
          selected: true,
          data: { ...n.data, isGroup: true },
        }
      }
      const updated = memberIds.has(n.id) ? withGroupId(n, groupId) : n
      return updated.selected ? { ...updated, selected: false } : updated
    })
  } else {
    const rects = top.map(rectOf)
    const minX = Math.min(...rects.map((r) => r.x))
    const minY = Math.min(...rects.map((r) => r.y))
    const maxX = Math.max(...rects.map((r) => r.x + r.w))
    const maxY = Math.max(...rects.map((r) => r.y + r.h))
    groupId = newNodeId()
    const frame = buildGroupFrame(groupId, 'Group', {
      x: minX - GROUP_PADDING,
      y: minY - GROUP_PADDING - GROUP_TITLE_HEIGHT,
      width: maxX - minX + GROUP_PADDING * 2,
      height: maxY - minY + GROUP_PADDING * 2 + GROUP_TITLE_HEIGHT,
      zIndex: minZ - 1,
      parentId,
    })
    frame.selected = true
    // Insert the frame just before its first member so it renders beneath it.
    const firstIdx = nodes.findIndex((n) => memberIds.has(n.id))
    next = []
    nodes.forEach((n, i) => {
      if (i === firstIdx) next.push(frame)
      const updated = memberIds.has(n.id) ? withGroupId(n, groupId) : n
      next.push(updated.selected ? { ...updated, selected: false } : updated)
    })
  }
  return { nodes: next, groupId }
}

/** A new frame node built from the `group` basic shape. */
export function buildGroupFrame(id, label, { x, y, width, height, zIndex = -1, parentId = null }) {
  const def = BASIC_SHAPES.find((s) => s.id === 'group')
  const data = { ...def.defaultData, label }
  if (parentId) data.groupId = parentId
  return { id, type: 'shape', position: { x, y }, width, height, zIndex, data }
}

/**
 * Dissolve the selected containers. Members move up to the container's own
 * parent. A dedicated frame (`group` shape) is removed along with the edges
 * attached to it; any other shape that was acting as a container stays and
 * just stops being one. Returns `{ nodes, edges }`, or null if nothing changed.
 */
export function ungroupNodes(nodes, edges, selectedIds) {
  const groups = nodes.filter((n) => selectedIds.has(n.id) && isGroupNode(n))
  if (!groups.length) return null
  const parentOf = new Map(groups.map((g) => [g.id, g.data?.groupId || null]))
  const removed = new Set(groups.filter((g) => g.data.shapeType === 'group').map((g) => g.id))

  // Walk up past any dissolved containers to the nearest surviving one.
  const resolveParent = (gid) => {
    const seen = new Set()
    while (gid && parentOf.has(gid) && !seen.has(gid)) { seen.add(gid); gid = parentOf.get(gid) }
    return gid
  }

  const nextNodes = []
  for (const n of nodes) {
    if (removed.has(n.id)) continue
    let updated = n
    if (parentOf.has(n.id)) {
      const data = { ...n.data }
      delete data.isGroup
      updated = { ...n, data }
    }
    const g = updated.data?.groupId
    if (g && parentOf.has(g)) {
      updated = withGroupId(updated, resolveParent(g))
      updated = { ...updated, selected: true }
    }
    nextNodes.push(updated)
  }
  const nextEdges = edges.filter((e) => !removed.has(e.source) && !removed.has(e.target))
  return { nodes: nextNodes, edges: nextEdges }
}

/**
 * Take the given nodes out of their group. The frame keeps its size; a
 * removed shape that sits inside a frame only rejoins if it is dropped there
 * again (or grouped), not on its own.
 */
export function removeFromGroup(nodes, ids) {
  return nodes.map((n) => (ids.has(n.id) ? withGroupId(n, null) : n))
}

/**
 * Copies of `nodes` with fresh ids, offset by `offset` px. `idMap` (old → new)
 * is filled in. Membership is remapped inside the copied set; a copied member
 * whose frame was not copied stays in the original frame.
 */
export function cloneNodes(nodes, idMap = {}, offset = 20) {
  for (const n of nodes) idMap[n.id] = newNodeId()
  return nodes.map((n) => {
    const g = n.data?.groupId
    const copy = {
      ...n,
      id: idMap[n.id],
      position: { x: n.position.x + offset, y: n.position.y + offset },
    }
    return g && idMap[g] ? withGroupId(copy, idMap[g]) : copy
  })
}

/** Clear `groupId` on nodes whose container no longer exists. */
export function dropDanglingGroupIds(nodes) {
  const ids = new Set(nodes.map((n) => n.id))
  if (!nodes.some((n) => n.data?.groupId && !ids.has(n.data.groupId))) return nodes
  return nodes.map((n) => (n.data?.groupId && !ids.has(n.data.groupId) ? withGroupId(n, null) : n))
}

/**
 * Extra React Flow position changes so that dragging a container drags its
 * contents along. Only drag changes (which carry a `dragging` flag) are
 * followed — resizing a frame does not move what's inside it.
 */
export function groupDragChanges(changes, nodes) {
  const moving = changes.filter((c) => c.type === 'position' && c.position && 'dragging' in c)
  if (!moving.length) return []
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const alreadyMoving = new Set(moving.map((c) => c.id))
  const extra = []
  for (const c of moving) {
    const g = byId.get(c.id)
    if (!isGroupNode(g)) continue
    const dx = c.position.x - g.position.x
    const dy = c.position.y - g.position.y
    for (const id of getDescendantIds(nodes, [g.id])) {
      if (alreadyMoving.has(id)) continue
      alreadyMoving.add(id)
      const d = byId.get(id)
      extra.push({
        id,
        type: 'position',
        position: { x: d.position.x + dx, y: d.position.y + dy },
        dragging: c.dragging,
      })
    }
  }
  return extra
}

/**
 * After a drag ends: a dropped non-member joins the innermost frame under its
 * centre; members stay in their group (or move to another group they were
 * dropped onto). Affected frames are then refit to their contents, growing or
 * shrinking. Nodes that only moved because an ancestor was dragged are skipped.
 */
export function reassignMembership(nodes, droppedIds) {
  if (!droppedIds.size) return nodes
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const targets = new Map()
  for (const id of droppedIds) {
    const n = byId.get(id)
    if (!n) continue
    if (ancestorIds(byId, n).some((a) => droppedIds.has(a))) continue
    const container = findContainerAt(nodes, n)
    let gid = container?.id || null
    // Dragging never takes a shape out of its group: the frame refits to
    // follow it instead (use "Remove from group" to take it out). Dropping it
    // onto another group that isn't one of its frame's parents moves it there.
    const current = byId.get(n.data?.groupId)
    if (current && gid !== current.id) {
      const currentAncestors = ancestorIds(byId, current)
      if (!gid || currentAncestors.includes(gid)) gid = current.id
    }
    if ((n.data?.groupId || null) !== gid) targets.set(id, gid)
  }
  const next = targets.size
    ? nodes.map((n) => (targets.has(n.id) ? withGroupId(n, targets.get(n.id)) : n))
    : nodes
  // Refit the frames the dropped nodes are in now, and any frame a node just
  // left (it may need to shrink).
  const frames = new Set()
  for (const id of droppedIds) {
    const before = byId.get(id)?.data?.groupId
    if (before) frames.add(before)
    const after = targets.has(id) ? targets.get(id) : before
    if (after) frames.add(after)
  }
  return fitFramesToContents(next, frames)
}

/** Height of a frame's title strip, from its label's line count. */
function titleHeightOf(frame) {
  const lines = String(frame.data?.label || '').split('\n').length
  const fontSize = frame.data?.fontSize || 13
  return Math.max(GROUP_TITLE_HEIGHT, Math.ceil(lines * fontSize * 1.35 + 12))
}

/**
 * Fit each given frame tightly around its members (padding on the sides and
 * bottom, title strip on top) — growing or shrinking — then refit its parent
 * frames the same way. Frames with no members are left alone.
 */
export function fitFramesToContents(nodes, frameIds) {
  let out = nodes
  for (const start of frameIds) {
    const seen = new Set()
    let gid = start
    while (gid && !seen.has(gid)) {
      seen.add(gid)
      const g = out.find((n) => n.id === gid)
      if (!g || !isGroupNode(g)) break
      const members = out.filter((n) => n.data?.groupId === gid && n.id !== gid)
      if (!members.length) break
      const rects = members.map(rectOf)
      const x1 = Math.min(...rects.map((r) => r.x)) - GROUP_PADDING
      const y1 = Math.min(...rects.map((r) => r.y)) - GROUP_PADDING - titleHeightOf(g)
      const x2 = Math.max(...rects.map((r) => r.x + r.w)) + GROUP_PADDING
      const y2 = Math.max(...rects.map((r) => r.y + r.h)) + GROUP_PADDING
      const r = rectOf(g)
      if (x1 !== r.x || y1 !== r.y || x2 - x1 !== r.w || y2 - y1 !== r.h) {
        const fitted = { ...g, position: { x: x1, y: y1 }, width: x2 - x1, height: y2 - y1 }
        // Drop the stale measurement so React Flow uses the new size.
        delete fitted.measured
        out = out.map((n) => (n.id === gid ? fitted : n))
      }
      gid = g.data?.groupId
    }
  }
  return out
}

/** Frame ids that directly hold any of the given nodes. */
export function framesOf(nodes, ids) {
  const out = new Set()
  for (const n of nodes) if (ids.has(n.id) && n.data?.groupId) out.add(n.data.groupId)
  return out
}

/**
 * Grow (never shrink) the containers of the given nodes, and their ancestors,
 * so each node sits fully inside with padding. Used when a shape is dropped
 * into a frame from the library, so an empty frame doesn't collapse onto its
 * first shape.
 */
export function growContainersToFit(nodes, ids) {
  let out = nodes
  for (const id of ids) {
    let byId = new Map(out.map((n) => [n.id, n]))
    let child = byId.get(id)
    const seen = new Set()
    while (child && child.data?.groupId && !seen.has(child.data.groupId)) {
      seen.add(child.data.groupId)
      const g = byId.get(child.data.groupId)
      if (!g) break
      const c = rectOf(child)
      const r = rectOf(g)
      const x1 = Math.min(r.x, c.x - GROUP_PADDING)
      const y1 = Math.min(r.y, c.y - GROUP_PADDING - GROUP_TITLE_HEIGHT)
      const x2 = Math.max(r.x + r.w, c.x + c.w + GROUP_PADDING)
      const y2 = Math.max(r.y + r.h, c.y + c.h + GROUP_PADDING)
      if (x1 === r.x && y1 === r.y && x2 === r.x + r.w && y2 === r.y + r.h) break
      const grown = { ...g, position: { x: x1, y: y1 }, width: x2 - x1, height: y2 - y1 }
      // Drop the stale measurement so React Flow uses the new size.
      delete grown.measured
      out = out.map((n) => (n.id === g.id ? grown : n))
      byId = new Map(out.map((n) => [n.id, n]))
      child = grown
    }
  }
  return out
}

/**
 * Copies of the nodes with render-time z-index fixes, so a container is
 * always beneath its contents: a member is never hidden below its frame,
 * even if the frame was brought to the front. (Selection never changes
 * stacking: Canvas turns off React Flow's elevate-on-select.) Node objects
 * that need no change keep their identity (React Flow skips re-adopting them).
 */
export const GROUP_NODE_CLASS = 'grafly-group'

export function layerNodesForRender(nodes) {
  if (!nodes.some(isGroupNode)) return nodes
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const eff = new Map()
  const effectiveZ = (n, seen = new Set()) => {
    if (eff.has(n.id)) return eff.get(n.id)
    seen.add(n.id)
    let z = n.zIndex || 0
    const parent = byId.get(n.data?.groupId)
    if (parent && !seen.has(parent.id)) {
      const pz = effectiveZ(parent, seen)
      if (z <= pz) z = pz + 1
    }
    eff.set(n.id, z)
    return z
  }
  return nodes.map((n) => {
    const zIndex = effectiveZ(n)
    // Containers get a class that lets clicks on their empty body fall
    // through to the canvas (see index.css), so a selection box can be
    // dragged inside a frame. The frame is grabbed by its title or border.
    const className = isGroupNode(n) ? GROUP_NODE_CLASS : n.className
    if (zIndex === (n.zIndex || 0) && className === n.className) return n
    return { ...n, zIndex, className }
  })
}

/**
 * Edges inside a frame get a z-index above that frame, so a frame that was
 * pushed up the stack (or a nested frame) never covers its own connectors.
 */
export function layerEdgesForRender(edges, renderNodes) {
  if (!renderNodes.some(isGroupNode)) return edges
  const byId = new Map(renderNodes.map((n) => [n.id, n]))
  const frameZ = (id) => {
    const n = byId.get(id)
    const g = n && byId.get(n.data?.groupId)
    return g ? (g.zIndex || 0) + 1 : null
  }
  return edges.map((e) => {
    const zs = [frameZ(e.source), frameZ(e.target)].filter((z) => z != null)
    if (!zs.length) return e
    const z = Math.max(...zs)
    return z > (e.zIndex || 0) ? { ...e, zIndex: z } : e
  })
}
