import { BASIC_SHAPES } from '../../data/basicShapes.js'
import {
  COLOR_EDGE_DEFAULT,
  COLOR_TEXT_DEFAULT,
  DEFAULT_FONT_WEIGHT,
  DEFAULT_STROKE_STYLE,
  DEFAULT_OPACITY,
  DEFAULT_FONT_SIZE,
} from '../styleConstants.js'
import { applyAutoLayout } from './layout.js'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function freshNodeId() {
  return `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
}
function freshEdgeId() {
  return `e_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
}

// Mermaid IDs must be alphanumeric
function sanitizeId(id) {
  const safe = id.replace(/[^A-Za-z0-9]/g, '')
  return /^\d/.test(safe) ? 'n' + safe : (safe || 'node')
}

function escapeLbl(s) {
  return (s || '')
    .replace(/&/g, '#amp;')
    .replace(/"/g, '#quot;')
    .replace(/</g, '#lt;')
    .replace(/>/g, '#gt;')
    .replace(/\n/g, '<br/>')
}

function unescapeLbl(s) {
  return (s || '')
    .replace(/#quot;/g, '"')
    .replace(/#lt;/g, '<')
    .replace(/#gt;/g, '>')
    .replace(/#amp;/g, '&')
    .replace(/<br\/>/g, '\n')
}

// ─── Export ───────────────────────────────────────────────────────────────────

const SHAPE_TO_MERMAID = {
  rect:          (id, lbl) => `${id}["${lbl}"]`,
  textbox:       (id, lbl) => `${id}["${lbl}"]`,
  roundedRect:   (id, lbl) => `${id}("${lbl}")`,
  circle:        (id, lbl) => `${id}(("${lbl}"))`,
  diamond:       (id, lbl) => `${id}{"${lbl}"}`,
  hexagon:       (id, lbl) => `${id}{{"${lbl}"}}`,
  parallelogram: (id, lbl) => `${id}[/"${lbl}"/]`,
  cylinder:      (id, lbl) => `${id}[("${lbl}")]`,
  pill:          (id, lbl) => `${id}(["${lbl}"])`,
  callout:       (id, lbl) => `${id}>"${lbl}"]`,
  triangle:      (id, lbl) => `${id}[/"${lbl}"\\]`,
}

function nodeToMermaid(node, safeId, indent = '    ') {
  const lbl = escapeLbl(node.data.label) || ' '
  const st = node.data.shapeType
  const lines = []
  if (st.startsWith('aws-') || st.startsWith('gcp-')) {
    lines.push(`${indent}%% cloud:${st}`)
    lines.push(`${indent}${SHAPE_TO_MERMAID.rect(safeId, lbl)}`)
  } else {
    const fn = SHAPE_TO_MERMAID[st] ?? SHAPE_TO_MERMAID.rect
    lines.push(`${indent}${fn(safeId, lbl)}`)
  }
  return lines.join('\n')
}

function edgeToMermaid(edge, srcId, tgtId) {
  const d = edge.data ?? {}
  const labelSuffix = d.label ? ` |"${escapeLbl(d.label)}"|` : ''
  const dashed = d.edgeStyle === 'dashed' || d.edgeStyle === 'dotted'
  const bidir = d.arrowStart === true
  const noArrow = d.arrowType === 'open' && !bidir
  let arrow

  if (d.animated) {
    arrow = bidir ? `<==>` : `==>`
  } else if (dashed) {
    if (bidir)        arrow = `<-.->`
    else if (noArrow) arrow = `-.-`
    else              arrow = `-.->`
  } else {
    if (bidir)        arrow = `<-->`
    else if (noArrow) arrow = `---`
    else              arrow = `-->`
  }

  return `    ${srcId} ${arrow}${labelSuffix} ${tgtId}`
}

export function exportMermaid({ nodes = [], edges = [] }) {
  const idMap = {}
  const usedIds = new Set()
  for (const n of nodes) {
    let safe = sanitizeId(n.id)
    // deduplicate
    let candidate = safe
    let i = 2
    while (usedIds.has(candidate)) candidate = safe + i++
    idMap[n.id] = candidate
    usedIds.add(candidate)
  }

  // Group frames become `subgraph … end` blocks wrapping their members.
  const groupIds = new Set(nodes.filter(n => n.data?.isGroup).map(n => n.id))
  const parentOf = (n) => (groupIds.has(n.data?.groupId) && n.data.groupId !== n.id ? n.data.groupId : null)
  const nodeLines = []
  const visited = new Set()
  const emit = (parentId, indent) => {
    for (const n of nodes) {
      if (visited.has(n.id) || parentOf(n) !== parentId) continue
      visited.add(n.id)
      if (groupIds.has(n.id)) {
        const title = escapeLbl(n.data.label) || ' '
        nodeLines.push(`${indent}subgraph ${idMap[n.id]} ["${title}"]`)
        emit(n.id, indent + '    ')
        nodeLines.push(`${indent}end`)
      } else {
        nodeLines.push(nodeToMermaid(n, idMap[n.id], indent))
      }
    }
  }
  emit(null, '    ')
  // Anything left over sits in a membership cycle — emit it flat.
  for (const n of nodes) if (!visited.has(n.id) && !groupIds.has(n.id)) nodeLines.push(nodeToMermaid(n, idMap[n.id]))

  const edgeLines = edges
    .filter(e => idMap[e.source] && idMap[e.target])
    .map(e => edgeToMermaid(e, idMap[e.source], idMap[e.target]))

  const parts = ['flowchart TD', '']
  if (nodeLines.length) parts.push(...nodeLines, '')
  if (edgeLines.length) parts.push(...edgeLines)

  return parts.join('\n').trimEnd()
}

// ─── Import ───────────────────────────────────────────────────────────────────

// Ranked node patterns (most-specific first)
const NODE_PATTERNS = [
  { re: /^(\w[\w-]*)\s*\[\("(.+?)"\)\]\s*$/,     shape: 'cylinder' },
  { re: /^(\w[\w-]*)\s*\(\["(.+?)"\]\)\s*$/,     shape: 'pill' },
  { re: /^(\w[\w-]*)\s*\{\{"(.+?)"\}\}\s*$/,     shape: 'hexagon' },
  { re: /^(\w[\w-]*)\s*\{"(.+?)"\}\s*$/,         shape: 'diamond' },
  { re: /^(\w[\w-]*)\s*\(\("(.+?)"\)\)\s*$/,     shape: 'circle' },
  { re: /^(\w[\w-]*)\s*\("(.+?)"\)\s*$/,         shape: 'roundedRect' },
  { re: /^(\w[\w-]*)\s*\[\/["']?(.+?)["']?\/\]\s*$/, shape: 'parallelogram' },
  { re: /^(\w[\w-]*)\s*\[\/["']?(.+?)["']?\\?\]\s*$/, shape: 'triangle' },
  { re: /^(\w[\w-]*)\s*>["']?(.+?)["']?\]\s*$/,  shape: 'callout' },
  { re: /^(\w[\w-]*)\s*\[["']?(.+?)["']?\]\s*$/, shape: 'rect' },
  { re: /^(\w[\w-]*)$/,                           shape: 'rect', labelFromId: true },
]

// Arrow patterns applied after label extraction. Each has 2 groups: src, tgt.
const ARROW_PATTERNS = [
  { re: /^(.+?)\s*<==>\s*(.+)$/,  animated: true,  bidir: true  },
  { re: /^(.+?)\s*==>\s*(.+)$/,   animated: true,  bidir: false },
  { re: /^(.+?)\s*<-.->(.+)$/,    style: 'dashed', bidir: true  },
  { re: /^(.+?)\s*-.->(.+)$/,     style: 'dashed', bidir: false },
  { re: /^(.+?)\s*-\.-\s*(.+)$/,  style: 'dashed', noArrow: true },
  { re: /^(.+?)\s*<-->\s*(.+)$/,  style: 'solid',  bidir: true  },
  { re: /^(.+?)\s*-->\s*(.+)$/,   style: 'solid',  bidir: false },
  { re: /^(.+?)\s*---\s*(.+)$/,   style: 'solid',  noArrow: true },
]

const ARROW_RE = /<==>|==>|<-.->|-.->|-\.-|<-->|-->|---|<--|--/

function hasArrow(line) {
  // Strip label first so |"text"| containing dashes doesn't falsely match
  const clean = line.replace(/\|["']?[^|]*?["']?\|/g, '')
  return ARROW_RE.test(clean)
}

function parseNode(line, pendingCloud) {
  for (const p of NODE_PATTERNS) {
    const m = line.match(p.re)
    if (m) {
      const id = m[1]
      const label = unescapeLbl(p.labelFromId ? id : m[2])
      const shapeType = pendingCloud || p.shape
      return { parsedId: id, label, shapeType }
    }
  }
  return null
}

function parseEdge(line) {
  // Step 1: extract |"label"| (or |label|) anywhere in the line
  let label = ''
  const cleanLine = line
    .replace(/\|"([^|]*)"\|/, (_, lbl) => { label = unescapeLbl(lbl.trim()); return ' ' })
    .replace(/\|([^|]+)\|/, (_, lbl) => { if (!label) label = unescapeLbl(lbl.trim()); return ' ' })
    .replace(/\s{2,}/g, ' ')
    .trim()

  // Step 2: match clean line against arrow patterns
  for (const p of ARROW_PATTERNS) {
    const m = cleanLine.match(p.re)
    if (!m) continue
    return {
      src: m[1].trim(),
      tgt: m[2].trim(),
      label,
      style: p.style || 'solid',
      animated: p.animated || false,
      bidir: p.bidir || false,
      noArrow: p.noArrow || false,
    }
  }
  return null
}

/**
 * Parse what follows `subgraph`:
 *   `id ["Title"]` / `id[Title]` → { id, title }
 *   `Title with spaces`          → id and title are the text (Mermaid rule)
 *   ``                            → an auto id
 */
function parseSubgraphHeader(rest, index) {
  const text = rest.trim()
  const m = text.match(/^([\w-]+)\s*\[\s*(.*?)\s*\]$/)
  if (m) return { id: m[1], title: unescapeLbl(m[2].replace(/^"(.*)"$/, '$1')) }
  if (!text) return { id: `subgraph${index + 1}`, title: '' }
  const title = unescapeLbl(text.replace(/^"(.*)"$/, '$1'))
  return { id: text, title }
}

function buildNode(parsedId, shapeType, label) {
  const shapeDef = BASIC_SHAPES.find(s => s.id === shapeType) ?? BASIC_SHAPES[0]
  return {
    id: freshNodeId(),
    type: 'shape',
    position: { x: 0, y: 0 },
    width: shapeDef.defaultWidth,
    height: shapeDef.defaultHeight,
    zIndex: 0,
    data: {
      ...shapeDef.defaultData,
      shapeType,
      label,
    },
    _parsedId: parsedId,
  }
}

function buildEdge(srcId, tgtId, props) {
  const data = {
    label: props.label || '',
    edgeStyle: props.style || 'solid',
    edgeColor: COLOR_EDGE_DEFAULT,
    edgeWidth: 2,
    animated: props.animated || false,
    pathType: props.pathType || 'smoothstep',
    arrowType: props.noArrow ? 'open' : 'filled',
    arrowStart: props.bidir || false,
    waypoint: null,
    labelOffsetY: props.labelOffsetY || 0,
  }
  // Only set when false — the default (arrowhead on) is omitted to keep
  // diagrams and the URL codec lean.
  if (props.arrowEnd === false) data.arrowEnd = false
  return {
    id: freshEdgeId(),
    type: 'custom',
    source: srcId,
    target: tgtId,
    data,
  }
}

// ─── Sequence diagram import ──────────────────────────────────────────────────

// actor/participant declaration: `participant BE as Label`
const SEQ_PARTICIPANT_RE = /^(actor|participant)\s+(\S+)(?:\s+as\s+(.+))?$/i
// message arrows, longest-first so longer tokens win before shorter prefixes
const SEQ_ARROW = '<<-->>|<<->>|-->>|--\\)|--x|-->|->>|->\\)|->|-x'
// target is a required single token (participant ids are alphanumeric);
// a mandatory target prevents the label from swallowing `B: hello` when the
// optional `:` is absent.
const SEQ_MESSAGE_RE = new RegExp(
  `^(\\S+?)\\s*(${SEQ_ARROW})\\s*([A-Za-z0-9_-]+)\\s*:?\\s*(.*)$`
)
const SEQ_NOTE_RE = /^Note\s+(over|left of|right of)\s+(.+?):\s*(.*)$/i
const SEQ_GROUP_RE = /^(loop|alt|opt|par|and|critical|break|else)\b(?:\s+(.*))?$/i
// rect rgb(r, g, b) — color components are optional (a plain `rect` is allowed)
const SEQ_RECT_RE = /^rect\b(?:\s*rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\))?.*$/i
// blocks that are closed with an `end` keyword (else/and are mid-block labels)
const SEQ_GROUP_END = new Set(['loop', 'alt', 'opt', 'par', 'critical', 'break'])

// Map a sequence-diagram arrow token to a Charty edge style
function seqArrowStyle(arrow) {
  return /--/.test(arrow) ? 'dashed' : 'solid'
}

// Drop the transient _parsedId field that buildNode attaches
function stripParsed(n) {
  const { _parsedId, ...rest } = n
  return rest
}

// Pick a readable text color for a given RGB background: dark on light, light
// on dark, so a rect title stays legible regardless of the band's color.
function contrastTextColor(color) {
  if (!color) return '#111827'
  const lum = (0.299 * color.r + 0.587 * color.g + 0.114 * color.b) / 255
  return lum > 0.5 ? '#111827' : '#FFFFFF'
}

function importSequenceDiagram(lines) {
  const participants = []      // { id, label, kind, nodeId, centerX }
  const partIndex = new Map()  // participant id -> participants index
  const rows = []              // { type, ... , row }
  const rectRegions = []       // { startRow, endRow, color, cols:Set, title }
  const blockStack = []        // entries: { type:'rect', region } | { type:'label' }
  let rowCounter = 0

  const ensureParticipant = (id) => {
    if (!partIndex.has(id)) {
      const idx = participants.length
      partIndex.set(id, idx)
      participants.push({ id, label: id, kind: 'participant' })
    }
    return partIndex.get(id)
  }

  // Innermost enclosing rect region (rects may nest inside loop/alt blocks).
  const currentRect = () => {
    for (let i = blockStack.length - 1; i >= 0; i--) {
      if (blockStack[i].type === 'rect') return blockStack[i].region
    }
    return null
  }

  for (const rawLine of lines) {
    const line = rawLine.replace(/%%.*$/, '').trim()
    if (!line) continue
    // header / global directives — ignored
    if (/^sequenceDiagram\b/i.test(line)) continue
    if (/^(autonumber|direction|title)\b/i.test(line)) continue
    // activation toggles don't create nodes/edges
    if (/^(activate|deactivate)\b/i.test(line)) continue

    const pm = line.match(SEQ_PARTICIPANT_RE)
    if (pm) {
      const idx = ensureParticipant(pm[2])
      participants[idx].label = pm[3] ? unescapeLbl(pm[3].trim()) : pm[2]
      participants[idx].kind = pm[1].toLowerCase()
      continue
    }

    if (/^end\b/i.test(line)) {
      const top = blockStack.pop()
      if (top && top.type === 'rect') top.region.endRow = rowCounter - 1
      continue
    }

    const gm = line.match(SEQ_GROUP_RE)
    if (gm) {
      const kw = gm[1].toLowerCase()
      const t = (gm[2] || '').trim()
      if (SEQ_GROUP_END.has(kw)) blockStack.push({ type: 'label' })
      rows.push({ type: 'group', label: t ? `${kw}: ${t}` : kw, row: rowCounter++ })
      continue
    }

    const rm = line.match(SEQ_RECT_RE)
    if (rm) {
      const region = {
        startRow: rowCounter,
        endRow: rowCounter,
        color: rm[1] != null ? { r: +rm[1], g: +rm[2], b: +rm[3] } : null,
        cols: new Set(),
        title: null,
      }
      rectRegions.push(region)
      blockStack.push({ type: 'rect', region })
      continue
    }

    const nm = line.match(SEQ_NOTE_RE)
    if (nm) {
      const subject = nm[2].split(',').map((s) => s.trim()).filter(Boolean)
      const ids = subject.map(ensureParticipant)
      const label = unescapeLbl(nm[3].trim())
      const region = currentRect()
      // A note that opens a rect (first content row) becomes that rect's title.
      // It is pushed as its own grid row (type 'title') so it reserves vertical
      // space and the first action under it is pushed down by CAPTION_EXTRA —
      // the same treatment group labels and standalone notes get. The title
      // text node itself is rendered from the rect band (which knows the band
      // width and color); the row loop skips 'title' rows.
      if (region && !region.title && region.startRow === rowCounter) {
        region.title = { label, ids }
        for (const id of ids) region.cols.add(id)
        rows.push({ type: 'title', label, ids, row: rowCounter++ })
        continue
      }
      if (region) for (const id of ids) region.cols.add(id)
      rows.push({
        type: 'note',
        placement: nm[1].toLowerCase(),
        ids,
        label,
        row: rowCounter++,
      })
      continue
    }

    const mm = line.match(SEQ_MESSAGE_RE)
    if (mm) {
      const src = ensureParticipant(mm[1])
      const tgt = mm[3] ? ensureParticipant(mm[3]) : null
      const region = currentRect()
      if (region) {
        region.cols.add(src)
        if (tgt != null) region.cols.add(tgt)
      }
      rows.push({
        type: 'message',
        src,
        tgt,
        label: unescapeLbl(mm[4].trim()),
        dashed: seqArrowStyle(mm[2]) === 'dashed',
        row: rowCounter++,
      })
      continue
    }
  }

  if (!participants.length) {
    throw new Error('No participants found. Is this a valid Mermaid sequence diagram?')
  }

  // ── Layout: participants across the top, lifelines descending below them, ──
  //    and each message drawn as a horizontal arrow between two lifelines at the
  //    row where it occurs (message text rides on the edge as its label).
  // Horizontal stride between participant columns. Wider columns give the
  // message-label pills room to fit on fewer lines without covering the
  // arrowheads (a pill wider than the column gap would hide them).
  const colGap = 400
  // Vertical stride between content rows. Sized so that, for back-to-back rect
  // bands, each band's top padding (titlePad) plus the band above's bottom
  // padding (bottomPad) never exceeds one stride — otherwise adjacent rects
  // would overlap.
  const rowGap = 50
  // Extra room inserted after a caption row (a group label, a Note over, or a
  // rect title) so the first action under it has breathing room instead of
  // sitting right on the caption's heels.
  const CAPTION_EXTRA = 30
  // A self-message row draws a rectangular loop (SELF_LOOP_H tall) below its
  // row line. Extra room after such a row keeps the loop's return leg clear of
  // the next row's content and of the following rect band's top padding.
  const SELF_LOOP_H = 44
  const SELF_LOOP_EXTRA = 35
  // Header offset keeps the participant row (y=0..P_HEIGHT) clear above the
  // first rect band, whose top sits at headerBottom - titlePad.
  const headerBottom = 156
  const P_WIDTH = 160
  const P_HEIGHT = 80
  const LIFELINE_W = 3

  // Y of each content row's line. Uniform stride, except a self-message row
  // gets extra room below it for its loop (SELF_LOOP_EXTRA) and a caption row
  // (group label / Note over / rect title) gets extra room below it so the
  // first action under it is clearly separated (CAPTION_EXTRA).
  const rowY = []
  for (let i = 0; i < rows.length; i++) {
    if (i === 0) { rowY.push(headerBottom); continue }
    const prev = rows[i - 1]
    const curr = rows[i]
    const extra =
      (prev.type === 'message' && curr.type === 'title') ? SELF_LOOP_EXTRA :
      (prev.type === 'group' || prev.type === 'note' || prev.type === 'title') ? CAPTION_EXTRA :
      0
    console.log(curr, prev, extra);
    rowY.push(rowY[i - 1] + rowGap + extra)
  }
  // Row indices can point past the last content row (a `rect` with no content
  // rows) — extend the grid uniformly in that case.
  const rowYAt = (row) => {
    if (rowY.length === 0) return headerBottom + row * rowGap
    if (row < rowY.length) return rowY[row]
    const last = rowY.length - 1
    return rowY[last] + (row - last) * rowGap
  }

  // Lifelines must extend down far enough to cover every action row (including
  // the loop hanging below the last self-message row).
  const maxRow = rows.length ? Math.max(...rows.map((r) => r.row)) : 0
  const lastRow = rows[maxRow]
  const lastRowExtra = lastRow && lastRow.type === 'message' && lastRow.src === lastRow.tgt
    ? SELF_LOOP_EXTRA
    : 0
  const seqBottom = rowYAt(maxRow) + rowGap + lastRowExtra
  const lifelineH = seqBottom - P_HEIGHT

  const participantNodes = participants.map((p, col) => {
    const node = buildNode(p.id, p.kind === 'actor' ? 'roundedRect' : 'rect', p.label)
    node.width = P_WIDTH
    node.height = P_HEIGHT
    node.position = { x: col * colGap, y: 0 }
    p.nodeId = node.id
    p.centerX = col * colGap + P_WIDTH / 2
    return node
  })

  const allNodes = [...participantNodes]
  const nodeById = new Map(allNodes.map((n) => [n.id, n]))
  const edges = []

  // Thin vertical lifeline under each participant (decorative).
  for (const p of participants) {
    const ln = buildNode(`lifeline_${p.id}`, 'rect', '')
    ln.width = LIFELINE_W
    ln.height = lifelineH
    ln.position = { x: p.centerX - LIFELINE_W / 2, y: P_HEIGHT }
    ln.data.fillColor = '#9CA3AF'
    ln.data.strokeColor = '#9CA3AF'
    ln.data.strokeWidth = 1
    allNodes.push(ln)
    nodeById.set(ln.id, ln)
  }

  // Bottom participants mirror the top row at the foot of each lifeline, the
  // way Mermaid renders sequence diagrams (a participant box at both ends of
  // every lifeline). They reuse each participant's label and shape so the
  // columns read identically top and bottom.
  for (const p of participants) {
    const node = buildNode(p.id, p.kind === 'actor' ? 'roundedRect' : 'rect', p.label)
    node.width = P_WIDTH
    node.height = P_HEIGHT
    node.position = { x: p.centerX - P_WIDTH / 2, y: seqBottom }
    allNodes.push(node)
    nodeById.set(node.id, node)
  }

  // Colored background bands for each `rect ... end` region, drawn behind
  // everything so they visually group the sequence under them.
  rectRegions.forEach((region, ri) => {
    const colsArr = [...region.cols]
    let minX, maxX
    if (colsArr.length) {
      minX = Math.min(...colsArr.map((c) => participants[c].centerX))
      maxX = Math.max(...colsArr.map((c) => participants[c].centerX))
    } else {
      minX = participants[0].centerX
      maxX = participants[participants.length - 1].centerX
    }
    const padX = 46
    // Pad the band above its first row (titlePad) and below its last
    // (bottomPad). titlePad + bottomPad is kept <= rowGap so adjacent bands
    // never overlap. The title — which is now its own grid row — sits just
    // below the band top, so a modest titlePad keeps it near the top of the
    // band while leaving the bulk of the caption-to-action gap to come from
    // the title row + CAPTION_EXTRA below it.
    const titlePad = 30
    const bottomPad = Math.min(26, rowGap - titlePad)
    // When the region's last row is a self-message the loop hangs SELF_LOOP_H
    // below the row line, so grow the band's bottom padding to contain it.
    // The extra room after that row (SELF_LOOP_EXTRA) pushes the following
    // band's top down to exactly SELF_LOOP_H + 4 below the row, so the two
    // bands meet without overlapping.
    const bottomRow = Math.max(region.startRow, region.endRow)
    const endRowData = rows[bottomRow]
    const lastRowSelf = endRowData && endRowData.type === 'message' && endRowData.src === endRowData.tgt
    const top = rowYAt(region.startRow) - titlePad
    const bottom = rowYAt(bottomRow) + (lastRowSelf ? SELF_LOOP_H + 4 : bottomPad)
    const bgWidth = maxX - minX + padX * 2
    const bg = buildNode(`rectbg_${ri}`, 'rect', '')
    bg.width = bgWidth
    bg.height = bottom - top
    bg.position = { x: minX - padX, y: top }
    bg.zIndex = -1
    bg.data.fillColor = region.color
      ? `rgba(${region.color.r}, ${region.color.g}, ${region.color.b}, 0.55)`
      : '#F3F4F6'
    bg.data.strokeColor = 'transparent'
    bg.data.strokeWidth = 0
    allNodes.push(bg)
    nodeById.set(bg.id, bg)

    // The rect's leading Note over becomes a title, centered at the top of the
    // band. Size it for a single line (don't wrap), but keep it inside the band.
    if (region.title && region.title.label) {
      const t = region.title.label
      const tn = buildNode(`recttitle_${ri}`, 'textbox', t)
      tn.zIndex = 1
      tn.data.fontWeight = '700'
      tn.data.textColor = contrastTextColor(region.color)
      tn.data.textAlign = 'center'
      const fontSize = tn.data.fontSize || 16
      const textW = t.length * fontSize * 0.55          // estimated single-line width
      tn.width = Math.max(120, Math.min(textW + 24, bgWidth - 40))
      tn.height = 22
      tn.position = {
        x: (minX + maxX) / 2 - tn.width / 2,
        // The title is its own grid row (region.startRow); center the text on
        // that row so it sits just below the band top, with the caption-to-
        // action gap coming from CAPTION_EXTRA below the row.
        y: rowYAt(region.startRow) - tn.height / 2,
      }
      allNodes.push(tn)
      nodeById.set(tn.id, tn)
    }
  })

  // Tiny invisible anchor points sit on the lifelines; straight edges between
  // two anchors at the same y render as horizontal arrows at that row.
  const makeAnchor = (id, x, y) => {
    const n = buildNode(id, 'circle', '')
    n.width = 4
    n.height = 4
    n.position = { x: x - 2, y: y - 2 }
    n.data.fillColor = 'transparent'
    n.data.strokeColor = 'transparent'
    n.data.strokeWidth = 0
    allNodes.push(n)
    nodeById.set(n.id, n)
    return n
  }

  let r_index = 0
  for (const r of rows) {
    const y = rowY[r.row]
    const i = r_index++
    const rowKey = `${i}_${r.row}`

    // Title rows are rendered from the rect band (which owns the band width
    // and color); they only live in `rows` to reserve their grid slot.
    if (r.type === 'title') continue

    if (r.type === 'group') {
      const n = buildNode(`g_${rowKey}`, 'textbox', r.label)
      n.width = Math.max(140, Math.min(520, r.label.length * 8))
      // Anchor the label over the first action inside this group so it reads
      // as a caption above that action, not as a tag on the far-left edge.
      let gx = participants[0].centerX
      for (let j = i + 1; j < rows.length; j++) {
        const rr = rows[j]
        if (rr.type === 'message') {
          const s = participants[rr.src].centerX
          const t = rr.tgt != null ? participants[rr.tgt].centerX : s
          gx = (s + t) / 2
          break
        }
        if (rr.type === 'note' || rr.type === 'group') continue
      }
      n.position = { x: gx - n.width / 2, y: y - 12 }
      n.height = 28
      n.data.fontSize = 13
      n.data.textAlign = 'center'
      allNodes.push(n)
      nodeById.set(n.id, n)
      continue
    }

    if (r.type === 'note') {
      // r.ids already holds participant indices (from ensureParticipant)
      const xs = r.ids.map((pid) => participants[pid].centerX)
      const midX = (Math.min(...xs) + Math.max(...xs)) / 2
      const n = buildNode(`note_${rowKey}`, 'callout', r.label)
      n.width = Math.max(140, Math.min(460, r.label.length * 8))
      n.height = 52
      n.position = { x: midX - n.width / 2, y: y - 26 }
      n.data.fontSize = 12
      n.data.textAlign = 'center'
      allNodes.push(n)
      nodeById.set(n.id, n)
      continue
    }

    if (r.type === 'message') {
      const sp = participants[r.src]
      const tp = r.tgt != null ? participants[r.tgt] : sp
      const style = r.dashed ? 'dashed' : 'solid'

      if (r.src === r.tgt) {
        // Self-message: the classic sequence-diagram loop — out to the right of
        // the lifeline, down, and back to the lifeline. Built from three
        // straight legs on four anchor points; only the return leg carries the
        // arrowhead and the label (the out/down legs use arrowEnd:false so no
        // stray arrowheads appear at the corners).
        const textW = (r.label || '').length * 6.05   // ~font 11 avg char width
        // Loop width grows with the label (pill maxWidth = loopW - 20) but is
        // capped so a long self-note wraps onto ~2 lines instead of running
        // into the neighbouring column's lifeline (columns are colGap apart).
        const loopW = Math.max(140, Math.min(textW + 40, 280))
        const aTop = makeAnchor(`ps_${rowKey}`, sp.centerX, y)
        const bTopRight = makeAnchor(`pb_${rowKey}`, sp.centerX + loopW, y)
        const cBotRight = makeAnchor(`pc_${rowKey}`, sp.centerX + loopW, y + SELF_LOOP_H)
        const dBot = makeAnchor(`pt_${rowKey}`, sp.centerX, y + SELF_LOOP_H)
        edges.push(
          buildEdge(aTop.id, bTopRight.id, { style, pathType: 'straight', arrowEnd: false }),
          buildEdge(bTopRight.id, cBotRight.id, { style, pathType: 'straight', arrowEnd: false }),
          buildEdge(cBotRight.id, dBot.id, {
            style,
            pathType: 'straight',
            label: r.label || '',
            // Center the pill inside the loop, on the return leg.
            labelOffsetY: -SELF_LOOP_H / 2,
          }),
        )
        continue
      }

      const srcAnchor = makeAnchor(`ps_${rowKey}`, sp.centerX, y)
      const tgtAnchor = makeAnchor(`pt_${rowKey}`, tp.centerX, y)
      edges.push(buildEdge(srcAnchor.id, tgtAnchor.id, {
        style,
        pathType: 'straight',
        label: r.label || '',
        // Draw the pill above the arrow line so the arrow stays visible from
        // lifeline to lifeline instead of being hidden under a wide pill.
        labelOffsetY: -14,
      }))
      continue
    }
  }

  return { nodes: allNodes.map(stripParsed), edges }
}

export function importMermaid(text) {
  if (!text || !text.trim()) throw new Error('Empty input')

  const lines = text.split('\n')

  // Route sequence diagrams to their own parser (they have no nodes/edges in
  // flowchart syntax, so the generic parser would render each line as a block).
  for (const raw of lines) {
    const t = raw.replace(/%%.*$/, '').trim()
    if (!t) continue
    if (/^sequenceDiagram\b/i.test(t)) {
      return importSequenceDiagram(lines)
    }
    break
  }

  // Strip direction line
  const firstLine = lines[0].trim().toLowerCase()
  const isHeader = firstLine.startsWith('flowchart') || firstLine.startsWith('graph')
  const bodyLines = isHeader ? lines.slice(1) : lines

  // Parse with comment tracking
  const nodeMap = new Map()   // parsedId → node
  const edgeDefs = []
  let pendingCloud = null
  // Subgraphs → group frames. A node belongs to the subgraph in which it is
  // first mentioned (by definition or as an edge endpoint).
  const subgraphs = new Map() // parsedId → { title, parent }
  const membership = new Map() // node parsedId → subgraph parsedId
  const sgStack = []
  const claim = (pid) => {
    const sg = sgStack[sgStack.length - 1]
    if (sg && !membership.has(pid) && !subgraphs.has(pid)) membership.set(pid, sg)
  }

  for (const rawLine of bodyLines) {
    // Extract cloud annotation from comment
    const cloudMatch = rawLine.match(/%%\s*cloud:([\w-]+)/)
    if (cloudMatch) {
      pendingCloud = cloudMatch[1]
      continue
    }
    // Strip inline comments
    const line = rawLine.replace(/%%.*$/, '').trim()
    if (!line) continue

    const sgMatch = line.match(/^subgraph\b\s*(.*)$/i)
    if (sgMatch) {
      const sg = parseSubgraphHeader(sgMatch[1], subgraphs.size)
      if (!subgraphs.has(sg.id)) {
        subgraphs.set(sg.id, { title: sg.title, parent: sgStack[sgStack.length - 1] ?? null })
      }
      sgStack.push(sg.id)
      pendingCloud = null
      continue
    }
    if (/^end$/i.test(line)) {
      sgStack.pop()
      continue
    }
    if (/^direction\s+\w+$/i.test(line)) continue

    if (hasArrow(line)) {
      const parsed = parseEdge(line)
      if (parsed) {
        // Endpoints may define their node inline: `api["API"] --> db[("DB")]`
        for (const end of ['src', 'tgt']) {
          const def = parseNode(parsed[end], null)
          if (def && def.parsedId !== parsed[end]) {
            nodeMap.set(def.parsedId, buildNode(def.parsedId, def.shapeType, def.label))
            parsed[end] = def.parsedId
          }
        }
        edgeDefs.push(parsed)
        claim(parsed.src)
        claim(parsed.tgt)
      }
      pendingCloud = null
    } else {
      const parsed = parseNode(line, pendingCloud)
      if (parsed && !subgraphs.has(parsed.parsedId)) {
        // Last definition wins
        nodeMap.set(parsed.parsedId, buildNode(parsed.parsedId, parsed.shapeType, parsed.label))
        claim(parsed.parsedId)
      }
      pendingCloud = null
    }
  }

  if (!nodeMap.size && !edgeDefs.length) {
    throw new Error('No nodes or edges found. Is this a valid Mermaid flowchart?')
  }

  // Create implicit nodes for IDs referenced only in edges (an edge may also
  // point at a subgraph, which is drawn as its frame).
  for (const e of edgeDefs) {
    for (const pid of [e.src, e.tgt]) {
      if (!nodeMap.has(pid) && !subgraphs.has(pid)) {
        nodeMap.set(pid, buildNode(pid, 'rect', pid))
      }
    }
  }

  // Frames go first so they sit beneath their members; deeper frames above
  // shallower ones.
  const depthOf = (sgId) => {
    let d = 0
    for (let p = subgraphs.get(sgId)?.parent; p && d < 100; p = subgraphs.get(p)?.parent) d++
    return d
  }
  const frameMap = new Map()
  for (const [pid, sg] of subgraphs) {
    const frame = buildNode(pid, 'group', sg.title)
    frame.zIndex = depthOf(pid) - 10
    frameMap.set(pid, frame)
  }
  for (const [pid, sg] of subgraphs) {
    if (sg.parent) frameMap.get(pid).data.groupId = frameMap.get(sg.parent).id
  }
  for (const [pid, sgId] of membership) {
    const node = nodeMap.get(pid)
    if (node) node.data.groupId = frameMap.get(sgId).id
  }

  // Build parsedId → charty id map
  const idMap = new Map()
  for (const [pid, node] of frameMap) idMap.set(pid, node.id)
  for (const [pid, node] of nodeMap) idMap.set(pid, node.id)

  const nodes = [...frameMap.values(), ...nodeMap.values()].map(n => {
    const { _parsedId, ...rest } = n
    return rest
  })

  const edges = edgeDefs
    .filter(e => idMap.has(e.src) && idMap.has(e.tgt))
    .map(e => buildEdge(idMap.get(e.src), idMap.get(e.tgt), e))

  applyAutoLayout(nodes, edges)

  return { nodes, edges }
}
