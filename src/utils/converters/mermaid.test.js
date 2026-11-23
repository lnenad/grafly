import { describe, it, expect } from 'vitest'
import { exportMermaid, importMermaid } from './mermaid.js'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeNode(id, overrides = {}) {
  return {
    id,
    type: 'shape',
    position: { x: 0, y: 0 },
    width: 160,
    height: 80,
    zIndex: 0,
    data: {
      shapeType: 'rect',
      label: 'Node',
      fillColor: '#EEF2FF',
      strokeColor: '#818CF8',
      strokeWidth: 2,
      strokeStyle: 'solid',
      textColor: '#111827',
      fontSize: 13,
      fontWeight: '600',
      opacity: 1,
      ...overrides,
    },
  }
}

function makeEdge(id, source, target, overrides = {}) {
  return {
    id,
    type: 'custom',
    source,
    target,
    data: {
      label: '',
      edgeStyle: 'solid',
      edgeColor: '#6B7280',
      edgeWidth: 2,
      animated: false,
      pathType: 'smoothstep',
      arrowType: 'filled',
      arrowStart: false,
      waypoint: null,
      ...overrides,
    },
  }
}

// ─── exportMermaid ─────────────────────────────────────────────────────────────

describe('exportMermaid', () => {
  it('produces flowchart TD header', () => {
    const out = exportMermaid({ nodes: [], edges: [] })
    expect(out).toMatch(/^flowchart TD/)
  })

  it('maps rect shapeType to ["label"] syntax', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'rect', label: 'Start' })], edges: [] })
    expect(out).toContain('["Start"]')
  })

  it('maps textbox to ["label"]', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'textbox', label: 'Text' })], edges: [] })
    expect(out).toContain('["Text"]')
  })

  it('maps roundedRect to ("label")', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'roundedRect', label: 'A' })], edges: [] })
    expect(out).toMatch(/\("A"\)/)
  })

  it('maps circle to (("label"))', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'circle', label: 'C' })], edges: [] })
    expect(out).toContain('(("C"))')
  })

  it('maps diamond to {"label"}', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'diamond', label: 'D' })], edges: [] })
    expect(out).toContain('{"D"}')
  })

  it('maps hexagon to {{"label"}}', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'hexagon', label: 'H' })], edges: [] })
    expect(out).toContain('{{"H"}}')
  })

  it('maps parallelogram to [/"label"/]', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'parallelogram', label: 'P' })], edges: [] })
    expect(out).toContain('[/"P"/]')
  })

  it('maps cylinder to [("label")]', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'cylinder', label: 'DB' })], edges: [] })
    expect(out).toContain('[("DB")]')
  })

  it('maps pill to (["label"])', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'pill', label: 'Pill' })], edges: [] })
    expect(out).toContain('(["Pill"])')
  })

  it('maps callout to >"label"]', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'callout', label: 'Note' })], edges: [] })
    expect(out).toContain('>"Note"]')
  })

  it('maps triangle to [/"label"\\]', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'triangle', label: 'T' })], edges: [] })
    expect(out).toContain('[/"T"\\]')
  })

  it('annotates aws-* shapes with %% cloud comment and falls back to rect syntax', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'aws-ec2', label: 'EC2' })], edges: [] })
    expect(out).toContain('%% cloud:aws-ec2')
    expect(out).toContain('["EC2"]')
  })

  it('annotates gcp-* shapes with %% cloud comment', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { shapeType: 'gcp-storage', label: 'GCS' })], edges: [] })
    expect(out).toContain('%% cloud:gcp-storage')
  })

  it('escapes double-quotes in labels', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { label: 'Say "hello"' })], edges: [] })
    expect(out).toContain('#quot;')
    expect(out).not.toContain('"hello"')
  })

  it('escapes < and > as #lt; and #gt;', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { label: 'a < b > c' })], edges: [] })
    expect(out).toContain('#lt;')
    expect(out).toContain('#gt;')
  })

  it('replaces empty label with a space to avoid Mermaid parse errors', () => {
    const out = exportMermaid({ nodes: [makeNode('n1', { label: '' })], edges: [] })
    expect(out).not.toContain('[""]')
    expect(out).toContain('[" "]')
  })

  it('renders solid arrow edge as -->', () => {
    const out = exportMermaid({
      nodes: [makeNode('n1'), makeNode('n2')],
      edges: [makeEdge('e1', 'n1', 'n2')],
    })
    expect(out).toMatch(/-->/)
  })

  it('renders solid no-arrow edge as ---', () => {
    const out = exportMermaid({
      nodes: [makeNode('n1'), makeNode('n2')],
      edges: [makeEdge('e1', 'n1', 'n2', { arrowType: 'open' })],
    })
    expect(out).toMatch(/---/)
  })

  it('renders dashed arrow edge as -.->', () => {
    const out = exportMermaid({
      nodes: [makeNode('n1'), makeNode('n2')],
      edges: [makeEdge('e1', 'n1', 'n2', { edgeStyle: 'dashed' })],
    })
    expect(out).toMatch(/-\.->/)
  })

  it('renders animated edge as ==>', () => {
    const out = exportMermaid({
      nodes: [makeNode('n1'), makeNode('n2')],
      edges: [makeEdge('e1', 'n1', 'n2', { animated: true })],
    })
    expect(out).toMatch(/==>/)
  })

  it('renders bidirectional edge with <', () => {
    const out = exportMermaid({
      nodes: [makeNode('n1'), makeNode('n2')],
      edges: [makeEdge('e1', 'n1', 'n2', { arrowStart: true })],
    })
    expect(out).toMatch(/</)
  })

  it('renders edge with label using |"label"| syntax', () => {
    const out = exportMermaid({
      nodes: [makeNode('n1'), makeNode('n2')],
      edges: [makeEdge('e1', 'n1', 'n2', { label: 'yes' })],
    })
    expect(out).toContain('|"yes"|')
  })

  it('skips edges where source or target is not in the node list', () => {
    const out = exportMermaid({
      nodes: [makeNode('n1')],
      edges: [makeEdge('e1', 'n1', 'missing')],
    })
    // No edge lines should appear (only header + node)
    expect(out).not.toContain('->')
  })

  it('handles empty nodes and edges gracefully', () => {
    const out = exportMermaid({ nodes: [], edges: [] })
    expect(out).toBe('flowchart TD')
  })
})

// ─── importMermaid ─────────────────────────────────────────────────────────────

describe('importMermaid', () => {
  it('parses a simple flowchart with 2 nodes and 1 edge', () => {
    const { nodes, edges } = importMermaid('flowchart TD\n    A["Start"] --> B["End"]')
    expect(nodes).toHaveLength(2)
    expect(edges).toHaveLength(1)
  })

  it('parses rect node syntax ["label"]', () => {
    const { nodes } = importMermaid('flowchart TD\n    A["My Node"]')
    expect(nodes[0].data.shapeType).toBe('rect')
    expect(nodes[0].data.label).toBe('My Node')
  })

  it('parses roundedRect node syntax ("label")', () => {
    const { nodes } = importMermaid('flowchart TD\n    A("Rounded")')
    expect(nodes[0].data.shapeType).toBe('roundedRect')
    expect(nodes[0].data.label).toBe('Rounded')
  })

  it('parses circle node syntax (("label"))', () => {
    const { nodes } = importMermaid('flowchart TD\n    A(("Circle"))')
    expect(nodes[0].data.shapeType).toBe('circle')
  })

  it('parses diamond node syntax {"label"}', () => {
    const { nodes } = importMermaid('flowchart TD\n    A{"Diamond"}')
    expect(nodes[0].data.shapeType).toBe('diamond')
  })

  it('parses hexagon node syntax {{"label"}}', () => {
    const { nodes } = importMermaid('flowchart TD\n    A{{"Hex"}}')
    expect(nodes[0].data.shapeType).toBe('hexagon')
  })

  it('parses cylinder node syntax [("label")]', () => {
    const { nodes } = importMermaid('flowchart TD\n    A[("DB")]')
    expect(nodes[0].data.shapeType).toBe('cylinder')
  })

  it('parses pill node syntax (["label"])', () => {
    const { nodes } = importMermaid('flowchart TD\n    A(["Pill"])')
    expect(nodes[0].data.shapeType).toBe('pill')
  })

  it('parses edge labels from |"text"| syntax', () => {
    const { edges } = importMermaid('flowchart TD\n    A -->|"yes"| B')
    expect(edges[0].data.label).toBe('yes')
  })

  it('strips %% comments before parsing', () => {
    const { nodes, edges } = importMermaid('flowchart TD\n    %% this is a comment\n    A["Start"] --> B["End"]')
    expect(nodes).toHaveLength(2)
    expect(edges).toHaveLength(1)
  })

  it('parses %% cloud:aws-ec2 annotation and sets shapeType', () => {
    const text = 'flowchart TD\n    %% cloud:aws-ec2\n    A["EC2"]'
    const { nodes } = importMermaid(text)
    expect(nodes[0].data.shapeType).toBe('aws-ec2')
  })

  it('parses %% cloud:gcp-storage annotation', () => {
    const text = 'flowchart TD\n    %% cloud:gcp-storage\n    A["GCS"]'
    const { nodes } = importMermaid(text)
    expect(nodes[0].data.shapeType).toBe('gcp-storage')
  })

  it('creates implicit rect nodes referenced only in edges', () => {
    const { nodes } = importMermaid('flowchart TD\n    A --> B')
    expect(nodes).toHaveLength(2)
    expect(nodes.every(n => n.data.shapeType === 'rect')).toBe(true)
  })

  it('unescapes #quot; back to " in labels', () => {
    const { nodes } = importMermaid('flowchart TD\n    A["Say #quot;hello#quot;"]')
    expect(nodes[0].data.label).toBe('Say "hello"')
  })

  it('unescapes #lt; and #gt;', () => {
    const { nodes } = importMermaid('flowchart TD\n    A["a #lt; b #gt; c"]')
    expect(nodes[0].data.label).toBe('a < b > c')
  })

  it('throws on completely invalid input', () => {
    expect(() => importMermaid('not a diagram at all !!!@@@###')).toThrow()
  })

  it('throws on empty input', () => {
    expect(() => importMermaid('')).toThrow()
    expect(() => importMermaid('   ')).toThrow()
  })

  it('assigns positions (auto-layout applied)', () => {
    const { nodes } = importMermaid('flowchart TD\n    A["Start"] --> B["End"]')
    expect(nodes[0].position.x).toBeDefined()
    expect(nodes[1].position.x).toBeDefined()
    // Two connected nodes should have different x values
    expect(nodes[0].position.x).not.toBe(nodes[1].position.x)
  })

  it('generates valid Charty node IDs', () => {
    const { nodes } = importMermaid('flowchart TD\n    A["Node"]')
    expect(nodes[0].id).toMatch(/^n_\d+_[a-z0-9]+$/)
  })

  it('parses graph LR direction prefix without error', () => {
    const { nodes } = importMermaid('graph LR\n    A["LR"]')
    expect(nodes).toHaveLength(1)
  })

  it('round-trip: export then import preserves labels and shape types', () => {
    const original = {
      nodes: [
        makeNode('n1', { shapeType: 'rect',    label: 'Start' }),
        makeNode('n2', { shapeType: 'diamond', label: 'Decision' }),
        makeNode('n3', { shapeType: 'circle',  label: 'End' }),
      ],
      edges: [makeEdge('e1', 'n1', 'n2'), makeEdge('e2', 'n2', 'n3')],
    }
    const text = exportMermaid(original)
    const { nodes, edges } = importMermaid(text)

    const labels = nodes.map(n => n.data.label).sort()
    expect(labels).toEqual(['Decision', 'End', 'Start'])

    const shapes = nodes.map(n => n.data.shapeType).sort()
    expect(shapes).toEqual(['circle', 'diamond', 'rect'])

    expect(edges).toHaveLength(2)
  })

  it('nodes have required Charty fields after import', () => {
    const { nodes } = importMermaid('flowchart TD\n    A["Test"]')
    const n = nodes[0]
    expect(n.type).toBe('shape')
    expect(n.position).toBeDefined()
    expect(n.data.shapeType).toBeDefined()
    expect(n.data.label).toBeDefined()
  })
})

// ─── Sequence diagram import ──────────────────────────────────────────────────

describe('importMermaid (sequence diagrams)', () => {
  const SAMPLE = `sequenceDiagram
    autonumber
    actor Provider
    actor Owner as Medspa Owner
    participant FE as Moxie Frontend
    participant BE as Moxie Backend<br/>(scribe app)
    participant TF as Twofold Partner API
    actor Ops as Moxie Ops<br/>(main account only)

    rect rgb(240, 248, 255)
    Note over Provider,TF: 1 — Provider links their Twofold account (OAuth)
    Provider->>FE: Click "Connect Twofold"
    FE->>BE: twofoldOauthUrlV2 query
    BE->>TF: Build signed consent URL (partner key, PKCE)
    BE-->>FE: Consent URL
    end`

  it('detects sequenceDiagram and routes to the sequence parser', () => {
    const { nodes, edges } = importMermaid(SAMPLE)
    expect(nodes.length).toBeGreaterThan(0)
    expect(edges.length).toBeGreaterThan(0)
  })

  it('creates one node per participant with aliased labels', () => {
    const { nodes } = importMermaid(SAMPLE)
    const labels = nodes.map((n) => n.data.label)
    expect(labels).toContain('Provider')
    expect(labels).toContain('Medspa Owner')
    expect(labels).toContain('Moxie Frontend')
  })

  it('converts <br/> in participant aliases to newlines', () => {
    const { nodes } = importMermaid(SAMPLE)
    const be = nodes.find((n) => n.data.label.startsWith('Moxie Backend'))
    expect(be.data.label).toContain('\n')
  })

  it('renders actors with a distinct shape from participants', () => {
    const { nodes } = importMermaid(SAMPLE)
    const provider = nodes.find((n) => n.data.label === 'Provider')
    expect(provider.data.shapeType).toBe('roundedRect')
    const fe = nodes.find((n) => n.data.label === 'Moxie Frontend')
    expect(fe.data.shapeType).toBe('rect')
  })

  it('creates a straight edge per message (source lifeline -> target lifeline)', () => {
    const { nodes, edges } = importMermaid(SAMPLE)
    // SAMPLE has 4 messages
    expect(edges.filter((e) => e.data.pathType === 'straight').length).toBe(4)
    expect(edges.every((e) => e.type === 'custom')).toBe(true)
    // every anchor referenced by an edge must exist
    for (const e of edges) {
      expect(nodes.some((n) => n.id === e.source)).toBe(true)
      expect(nodes.some((n) => n.id === e.target)).toBe(true)
    }
  })

  it('draws each message arrow horizontally at its row', () => {
    const { nodes, edges } = importMermaid(SAMPLE)
    const byId = new Map(nodes.map((n) => [n.id, n]))
    for (const e of edges) {
      const s = byId.get(e.source)
      const t = byId.get(e.target)
      expect(s.position.y).toBe(t.position.y)
    }
  })

  it('marks dashed -->> messages as dashed edges', () => {
    const { edges } = importMermaid(SAMPLE)
    const dashed = edges.filter((e) => e.data.edgeStyle === 'dashed')
    expect(dashed.length).toBeGreaterThan(0)
  })

  it('captures message text as edge-label pills', () => {
    const { edges } = importMermaid(SAMPLE)
    const labels = edges.map((e) => e.data.label)
    expect(labels).toContain('Click "Connect Twofold"')
    expect(labels).toContain('twofoldOauthUrlV2 query')
    expect(labels).toContain('Consent URL')
  })

  it('renders a Note over that opens a rect as the rect title, not a box', () => {
    const { nodes } = importMermaid(SAMPLE)
    const title = nodes.find((n) => n.data.label === '1 — Provider links their Twofold account (OAuth)')
    expect(title).toBeDefined()
    expect(title.data.shapeType).toBe('textbox')
    expect(title.zIndex).toBe(1)
    // the same note must NOT also appear as a callout box
    expect(nodes.some((n) => n.data.shapeType === 'callout' && n.data.label.includes('Provider links'))).toBe(false)
  })

  it('renders a Note over that does not open a rect as a callout box', () => {
    const text = `sequenceDiagram
      participant A
      participant B
      A->>B: work
      Note over A,B: mid-note`
    const { nodes } = importMermaid(text)
    const note = nodes.find((n) => n.data.shapeType === 'callout')
    expect(note).toBeDefined()
    expect(note.data.label).toBe('mid-note')
  })

  it('creates a background rect band behind the sequence with the rgb color', () => {
    const { nodes } = importMermaid(SAMPLE)
    const bg = nodes.find((n) => n.zIndex === -1)
    expect(bg).toBeDefined()
    expect(bg.data.shapeType).toBe('rect')
    expect(bg.data.fillColor).toBe('rgba(240, 248, 255, 0.55)')
    // it should span from the region's first row down past its last row
    expect(bg.height).toBeGreaterThan(200)
  })

  it('tracks rect end and renders only one background band per rect region', () => {
    const { nodes } = importMermaid(SAMPLE)
    const bgs = nodes.filter((n) => n.zIndex === -1)
    expect(bgs.length).toBe(1)
  })

  it('does not let back-to-back rect bands overlap each other', () => {
    const text = `sequenceDiagram
      participant A
      participant B
      rect rgb(255, 240, 240)
        A->>B: one
      end
      rect rgb(245, 245, 245)
        A->>B: two
      end`
    const { nodes } = importMermaid(text)
    const bgs = nodes.filter((n) => n.zIndex === -1).sort((a, b) => a.position.y - b.position.y)
    expect(bgs.length).toBe(2)
    // the second band starts at or below where the first band ends
    expect(bgs[1].position.y).toBeGreaterThanOrEqual(bgs[0].position.y + bgs[0].height - 1)
  })

  it('renders each rect in the diagram as its own background band', () => {
    const text = `sequenceDiagram
      participant A
      participant B
      rect rgb(255, 240, 240)
        A->>B: one
      end
      rect rgb(245, 245, 245)
        A->>B: two
      end`
    const { nodes } = importMermaid(text)
    const bgs = nodes.filter((n) => n.zIndex === -1)
    expect(bgs.length).toBe(2)
    expect(bgs[0].data.fillColor).toContain('255, 240, 240')
    expect(bgs[1].data.fillColor).toContain('245, 245, 245')
  })

  it('uses a light-on-dark text color when the rect color is dark', () => {
    const text = `sequenceDiagram
      participant A
      participant B
      rect rgb(30, 30, 90)
        Note over A,B: Dark block
        A->>B: hi
      end`
    const { nodes } = importMermaid(text)
    const title = nodes.find((n) => n.zIndex === 1)
    expect(title).toBeDefined()
    expect(title.data.textColor).toBe('#FFFFFF')
  })

  it('uses a dark-on-light text color when the rect color is light', () => {
    const text = `sequenceDiagram
      participant A
      participant B
      rect rgb(255, 255, 255)
        Note over A,B: Light block
        A->>B: hi
      end`
    const { nodes } = importMermaid(text)
    const title = nodes.find((n) => n.zIndex === 1)
    expect(title.data.textColor).toBe('#111827')
  })

  it('places the rect title inside a title bar at the top of its band', () => {
    const { nodes } = importMermaid(SAMPLE)
    const title = nodes.find((n) => n.zIndex === 1)
    const bg = nodes.find((n) => n.zIndex === -1)
    expect(title).toBeDefined()
    // title sits inside the band's reserved title bar (below the band top)
    expect(title.position.y).toBeGreaterThan(bg.position.y)
    expect(title.position.y + title.height).toBeLessThanOrEqual(bg.position.y + 52)
    // horizontally centered on the band
    const titleCenter = title.position.x + title.width / 2
    const bgCenter = bg.position.x + bg.width / 2
    expect(Math.abs(titleCenter - bgCenter)).toBeLessThan(2)
    // sized for a single line (width fits the text without wrapping)
    expect(title.width).toBeGreaterThanOrEqual(120)
    expect(title.height).toBeLessThan(40)
  })

  // Caption rows (group labels, Note overs, rect titles) get extra room below
  // them so the first action under each is clearly separated. A plain
  // message→message stride is exactly rowGap (90); a caption→action stride is
  // rowGap + CAPTION_EXTRA (120).
  const msgRowY = (nodes, edges, label) => {
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const e = edges.find((ed) => ed.data.label === label)
    return byId.get(e.source).position.y + 2 // anchor center sits on the row line
  }

  it('spaces a group label further from the next action than plain messages', () => {
    const text = `sequenceDiagram
      participant A
      participant B
      A->>B: first
      A->>B: second
      loop each item
        A->>B: inside
      end`
    const { nodes, edges } = importMermaid(text)
    const plainStride = msgRowY(nodes, edges, 'second') - msgRowY(nodes, edges, 'first')
    const group = nodes.find((n) => n.data.label === 'loop: each item')
    const groupRowY = group.position.y + 12 // label sits at rowY - 12
    const captionStride = msgRowY(nodes, edges, 'inside') - groupRowY
    expect(plainStride).toBe(50) // rowGap
    expect(captionStride).toBe(plainStride + 30)
  })

  it('spaces a Note over further from the next action than plain messages', () => {
    const text = `sequenceDiagram
      participant A
      participant B
      A->>B: first
      A->>B: second
      Note over A,B: a note
      A->>B: after note`
    const { nodes, edges } = importMermaid(text)
    const plainStride = msgRowY(nodes, edges, 'second') - msgRowY(nodes, edges, 'first')
    const note = nodes.find((n) => n.data.shapeType === 'callout')
    const noteRowY = note.position.y + 26 // callout sits at rowY - 26
    const captionStride = msgRowY(nodes, edges, 'after note') - noteRowY
    expect(plainStride).toBe(50) // rowGap
    expect(captionStride).toBe(plainStride + 30)
  })

  it('spaces a rect title further from the first action under it than plain messages', () => {
    const text = `sequenceDiagram
      participant A
      participant B
      A->>B: first
      A->>B: second
      rect rgb(240, 248, 255)
      Note over A,B: the title
      A->>B: inside
      end`
    const { nodes, edges } = importMermaid(text)
    const plainStride = msgRowY(nodes, edges, 'second') - msgRowY(nodes, edges, 'first')
    const title = nodes.find((n) => n.zIndex === 1)
    const titleRowY = title.position.y + title.height / 2 // centered on its row
    const captionStride = msgRowY(nodes, edges, 'inside') - titleRowY
    expect(plainStride).toBe(50) // rowGap
    expect(captionStride).toBe(plainStride + 30)
  })

  it('positions participants in a top row and sequence below', () => {
    const { nodes } = importMermaid(SAMPLE)
    const participants = nodes.filter((n) => n.position.y === 0)
    expect(participants.length).toBe(6)
    const seqNodes = nodes.filter((n) => n.position.y > 0)
    expect(seqNodes.length).toBeGreaterThan(0)
  })

  it('spaces participant columns widely so lifelines have room', () => {
    const { nodes } = importMermaid(SAMPLE)
    const cols = nodes
      .filter((n) => n.position.y === 0)
      .map((n) => n.position.x)
      .sort((a, b) => a - b)
    expect(cols[1] - cols[0]).toBe(400)
  })

  it('creates a tall lifeline node under every participant', () => {
    const { nodes } = importMermaid(SAMPLE)
    const lifelines = nodes.filter((n) => n.data.shapeType === 'rect' && n.width === 3)
    expect(lifelines.length).toBe(6)
    // each lifeline starts right below its participant and reaches past the last row
    expect(lifelines.every((ln) => ln.position.y === 80)).toBe(true)
    expect(lifelines[0].height).toBeGreaterThan(200)
  })

  it('places a matching participant at the foot of every lifeline', () => {
    const { nodes } = importMermaid(SAMPLE)
    const tops = nodes.filter((n) => n.position.y === 0)
    const lifelines = nodes.filter((n) => n.data.shapeType === 'rect' && n.width === 3)
    const lifelineFoot = lifelines[0].position.y + lifelines[0].height
    const bottoms = nodes.filter((n) => n.position.y === lifelineFoot)
    // one bottom participant per top participant
    expect(bottoms.length).toBe(tops.length)
    // same labels, top and bottom
    const topLabels = tops.map((n) => n.data.label).sort()
    const bottomLabels = bottoms.map((n) => n.data.label).sort()
    expect(bottomLabels).toEqual(topLabels)
  })

  it('keeps bottom participants aligned with their lifeline columns', () => {
    const { nodes } = importMermaid(SAMPLE)
    const lifelines = nodes.filter((n) => n.data.shapeType === 'rect' && n.width === 3)
    const lifelineFoot = lifelines[0].position.y + lifelines[0].height
    const tops = nodes.filter((n) => n.position.y === 0)
    const bottoms = nodes.filter((n) => n.position.y === lifelineFoot)
    // each bottom participant sits directly under its top participant
    for (const top of tops) {
      const bottom = bottoms.find((b) => b.position.x === top.position.x)
      expect(bottom).toBeDefined()
      expect(bottom.data.shapeType).toBe(top.data.shapeType)
      expect(bottom.width).toBe(top.width)
    }
  })

  it('supports loop/alt/end blocks', () => {
    const text = `sequenceDiagram
      participant A
      participant B
      loop each item
        A->>B: process
        alt ok
          B-->>A: done
        else fail
          B-->>A: error
        end
      end`
    const { nodes } = importMermaid(text)
    expect(nodes.some((n) => n.data.label === 'loop: each item')).toBe(true)
    expect(nodes.some((n) => n.data.label === 'alt: ok')).toBe(true)
    expect(nodes.some((n) => n.data.label === 'else: fail')).toBe(true)
  })

  it('handles self-messages without crashing', () => {
    const text = `sequenceDiagram
      participant A
      A->>A: self note`
    const { nodes, edges } = importMermaid(text)
    // one self-message -> 3-leg rectangular loop; the label rides the return leg
    expect(edges.length).toBe(3)
    expect(edges[2].data.label).toBe('self note')
    expect(nodes.filter((n) => n.position.y === 0).length).toBe(1)
  })

  it('draws self-messages as a rectangular loop returning to the lifeline', () => {
    const text = `sequenceDiagram
      participant A
      A->>A: do work`
    const { nodes, edges } = importMermaid(text)
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const [topLeg, sideLeg, returnLeg] = edges
    const A = byId.get(topLeg.source)
    const B = byId.get(topLeg.target)
    const C = byId.get(sideLeg.target)
    const D = byId.get(returnLeg.target)
    // top leg goes right from the lifeline
    expect(A.position.y).toBe(B.position.y)
    expect(B.position.x).toBeGreaterThan(A.position.x)
    // side leg drops straight down
    expect(B.position.x).toBe(C.position.x)
    expect(C.position.y).toBeGreaterThan(B.position.y)
    // return leg goes back left to the same lifeline, lower down
    expect(C.position.y).toBe(D.position.y)
    expect(D.position.x).toBe(A.position.x)
    // only the return leg has an arrowhead; it carries the label
    expect(topLeg.data.arrowEnd).toBe(false)
    expect(sideLeg.data.arrowEnd).toBe(false)
    expect(returnLeg.data.arrowEnd).toBeUndefined()
    expect(returnLeg.data.arrowType).toBe('filled')
    // the loop fits within a single row gap so it never collides with the
    // next message row
    expect(C.position.y - B.position.y).toBeLessThan(90)
  })

  it('applies the message style to every leg of a dashed self-loop', () => {
    const text = `sequenceDiagram
      participant A
      A-->>A: async self`
    const { edges } = importMermaid(text)
    expect(edges).toHaveLength(3)
    expect(edges.every((e) => e.data.edgeStyle === 'dashed')).toBe(true)
    expect(edges[2].data.label).toBe('async self')
  })

  it('sizes a self-message loop to its label but keeps it in bounds', () => {
    const text = `sequenceDiagram
      participant A
      A->>A: Upsert TwofoldSeatAllocation(Moxie own per-medspa billing/audit record)`
    const { nodes, edges } = importMermaid(text)
    expect(edges.length).toBe(3)
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const sx = byId.get(edges[0].source).position.x + 2
    const tx = byId.get(edges[0].target).position.x + 2
    const loop = tx - sx
    // wide enough to avoid a narrow stack, but capped so it stays on-screen
    expect(loop).toBeGreaterThan(140)
    expect(loop).toBeLessThanOrEqual(280)
  })

  it('keeps a short self-message loop compact', () => {
    const text = `sequenceDiagram
      participant A
      A->>A: hi`
    const { nodes, edges } = importMermaid(text)
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const sx = byId.get(edges[0].source).position.x + 2
    const tx = byId.get(edges[0].target).position.x + 2
    expect(tx - sx).toBe(140)
  })

  it('supports Note over a single participant', () => {
    const text = `sequenceDiagram
      participant A
      Note over A: just a note`
    const { nodes } = importMermaid(text)
    expect(nodes.some((n) => n.data.shapeType === 'callout')).toBe(true)
  })

  it('creates implicit participants referenced only in messages', () => {
    const text = 'sequenceDiagram\n    A->>B: hello'
    const { nodes } = importMermaid(text)
    expect(nodes.filter((n) => n.position.y === 0).length).toBe(2)
  })

  it('throws when no participants are found', () => {
    expect(() => importMermaid('sequenceDiagram\n    just some text')).toThrow()
  })
})
