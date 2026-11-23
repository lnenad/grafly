import { create } from 'zustand'
import { applyNodeChanges, applyEdgeChanges, addEdge } from '@xyflow/react'
import {
  saveDiagram,
  loadDiagram,
  createDiagramId,
  setActiveDiagram,
  getActiveDiagram,
  getAllDiagrams,
} from '../utils/storage'
import {
  isGroupNode,
  findContainerAt,
  expandWithDescendants,
  groupNodes,
  ungroupNodes,
  removeFromGroup,
  groupDragChanges,
  reassignMembership,
  growContainersToFit,
  fitFramesToContents,
  framesOf,
  cloneNodes,
  dropDanglingGroupIds,
} from '../utils/groups'

const MAX_HISTORY = 50
let saveTimer = null

function debouncedSave(id, data) {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => saveDiagram(id, data), 400)
}

const DEFAULT_DIAGRAM_ID = 'default'

function loadInitial() {
  const activeId = getActiveDiagram() || DEFAULT_DIAGRAM_ID
  const saved = loadDiagram(activeId)
  const initial = {
    id: activeId,
    name: saved?.name || 'Untitled Diagram',
    nodes: saved?.nodes || [],
    edges: saved?.edges || [],
    viewport: saved?.viewport || { x: 0, y: 0, zoom: 1 },
  }
  // Persist immediately so the sidebar shows this diagram on first load
  // instead of appearing empty until the first canvas interaction saves it.
  if (!saved) {
    saveDiagram(initial.id, { name: initial.name, nodes: initial.nodes, edges: initial.edges, viewport: initial.viewport })
    setActiveDiagram(initial.id)
  }
  return initial
}

const initial = loadInitial()

const useDiagramStore = create((set, get) => ({
  // ── Current diagram ──
  id: initial.id,
  name: initial.name,
  nodes: initial.nodes,
  edges: initial.edges,
  viewport: initial.viewport,

  // ── History for undo/redo ──
  history: [{ nodes: initial.nodes, edges: initial.edges }],
  historyIndex: 0,

  // ── UI state ──
  selectedNodes: [],
  selectedEdges: [],
  clipboard: null,
  showMinimap: true,
  showGrid: true,
  snapToGrid: false,
  gridSize: 16,
  edgeType: 'smoothstep',

  // ── React Flow callbacks ──
  onNodesChange: (changes) => {
    // Dropped = nodes the user dragged (not the contents dragged along with a frame).
    const dropped = new Set(
      changes.filter((c) => c.type === 'position' && c.dragging === false).map((c) => c.id)
    )
    set((state) => {
      // Dragging a group frame drags everything inside it.
      const all = [...changes, ...groupDragChanges(changes, state.nodes)]
      let nodes = applyNodeChanges(all, state.nodes)
      // Dropping a shape onto a frame adds it to the group; frames refit to
      // their members (growing or shrinking) when members move.
      if (dropped.size) nodes = reassignMembership(nodes, dropped)
      // A member resized by hand: refit its frame too.
      const resized = new Set(changes.filter((c) => c.type === 'dimensions' && c.resizing === false).map((c) => c.id))
      if (resized.size) nodes = fitFramesToContents(nodes, framesOf(nodes, resized))
      return { nodes }
    })
    const ended = dropped.size > 0 ||
      changes.some((c) => c.type === 'dimensions' && c.resizing === false)
    if (ended) get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  onEdgesChange: (changes) => {
    set((state) => {
      const edges = applyEdgeChanges(changes, state.edges)
      return { edges }
    })
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  onConnect: (connection) => {
    set((state) => {
      const { edgeType } = state
      const edge = {
        ...connection,
        id: `e_${Date.now()}`,
        type: 'custom',
        data: {
          label: '',
          edgeStyle: 'solid',
          edgeColor: '#6B7280',
          edgeWidth: 2,
          animated: false,
        },
      }
      const edges = addEdge(edge, state.edges)
      return { edges }
    })
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  onViewportChange: (viewport) => {
    set({ viewport })
    const { id, nodes, edges, name } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  // ── Node operations ──
  addNode: (node) => {
    set((state) => {
      let added = node
      // New frames go beneath existing shapes so they never cover them.
      if (isGroupNode(added) && added.zIndex == null) added = { ...added, zIndex: -1 }
      // A shape dropped onto a frame joins that group.
      const container = findContainerAt(state.nodes, added)
      if (!container) return { nodes: [...state.nodes, added] }
      added = { ...added, data: { ...added.data, groupId: container.id } }
      return { nodes: growContainersToFit([...state.nodes, added], [added.id]) }
    })
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  // nodePatch: optional top-level fields (e.g. { height }) changed in the same
  // undo step — used when a label edit grows the shape to fit its text.
  updateNodeData: (nodeId, newData, nodePatch) => {
    set((state) => {
      const nodes = state.nodes.map((n) =>
        n.id === nodeId ? { ...n, ...nodePatch, data: { ...n.data, ...newData } } : n
      )
      // A shape that grew may now stick out of its group frame.
      return { nodes: nodePatch ? fitFramesToContents(nodes, framesOf(nodes, new Set([nodeId]))) : nodes }
    })
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  deleteSelected: () => {
    set((state) => {
      // Deleting a frame deletes what's inside it (Ungroup keeps the contents).
      const removed = expandWithDescendants(state.nodes, state.nodes.filter((n) => n.selected).map((n) => n.id))
      // Frames that lost members shrink to what's left.
      const affected = framesOf(state.nodes, removed)
      return {
        nodes: fitFramesToContents(state.nodes.filter((n) => !removed.has(n.id)), affected),
        edges: state.edges.filter((e) => !e.selected && !removed.has(e.source) && !removed.has(e.target)),
      }
    })
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  duplicateSelected: () => {
    set((state) => {
      const ids = expandWithDescendants(state.nodes, state.nodes.filter((n) => n.selected).map((n) => n.id))
      const newNodes = cloneNodes(state.nodes.filter((n) => ids.has(n.id)), {}).map((n) => ({ ...n, selected: false }))
      return { nodes: [...state.nodes, ...newNodes] }
    })
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  // ── History ──
  _pushHistory: () => {
    set((state) => {
      const snapshot = { nodes: state.nodes, edges: state.edges }
      const history = state.history.slice(0, state.historyIndex + 1)
      const next = [...history, snapshot].slice(-MAX_HISTORY)
      return { history: next, historyIndex: next.length - 1 }
    })
  },

  undo: () => {
    const { history, historyIndex } = get()
    if (historyIndex <= 0) return
    const prev = history[historyIndex - 1]
    set({ nodes: prev.nodes, edges: prev.edges, historyIndex: historyIndex - 1 })
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  redo: () => {
    const { history, historyIndex } = get()
    if (historyIndex >= history.length - 1) return
    const next = history[historyIndex + 1]
    set({ nodes: next.nodes, edges: next.edges, historyIndex: historyIndex + 1 })
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  canUndo: () => get().historyIndex > 0,
  canRedo: () => get().historyIndex < get().history.length - 1,

  // ── Diagram meta ──
  setName: (name) => {
    set({ name })
    const { id, nodes, edges, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
    setActiveDiagram(id)
  },

  // ── Load / reset ──
  loadFromData: (data) => {
    const id = data.id || createDiagramId()
    const nodes = data.nodes || []
    const edges = data.edges || []
    const name = data.name || 'Imported Diagram'
    const viewport = data.viewport || { x: 0, y: 0, zoom: 1 }
    set({
      id,
      name,
      nodes,
      edges,
      viewport,
      history: [{ nodes, edges }],
      historyIndex: 0,
    })
    saveDiagram(id, { name, nodes, edges, viewport })
    setActiveDiagram(id)
  },

  newDiagram: () => {
    const id = createDiagramId()
    const name = 'Untitled Diagram'
    set({
      id,
      name,
      nodes: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
      history: [{ nodes: [], edges: [] }],
      historyIndex: 0,
    })
    saveDiagram(id, { name, nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } })
    setActiveDiagram(id)
  },

  // ── Fit view trigger (incremented to signal Canvas to call fitView()) ──
  fitViewTrigger: 0,
  triggerFitView: () => set((s) => ({ fitViewTrigger: s.fitViewTrigger + 1 })),

  // ── Settings ──
  theme: localStorage.getItem('grafly_theme') || 'auto',
  isDark: false,
  setTheme: (theme) => { localStorage.setItem('grafly_theme', theme); set({ theme }) },
  setIsDark: (isDark) => set({ isDark }),
  setEdgeType: (edgeType) => set({ edgeType }),
  toggleMinimap: () => set((s) => ({ showMinimap: !s.showMinimap })),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  toggleSnapToGrid: () => set((s) => ({ snapToGrid: !s.snapToGrid })),
  setGridSize: (gridSize) => set({ gridSize }),

  // ── Selection ──
  onSelectionChange: ({ nodes, edges }) => {
    set({ selectedNodes: nodes, selectedEdges: edges })
  },

  // ── Edge update ──
  // skipHistory: true is used during continuous waypoint drag (mousemove) to avoid
  // flooding the history stack; CustomEdge calls pushHistory() once on mouseup.
  updateEdgeData: (edgeId, newData, { skipHistory = false } = {}) => {
    set((state) => ({
      edges: state.edges.map((e) =>
        e.id === edgeId ? { ...e, data: { ...e.data, ...newData } } : e
      ),
    }))
    if (!skipHistory) get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  pushHistory: () => get()._pushHistory(),

  // ── Programmatic selection (used by right-click) ──
  selectNode: (nodeId) => {
    set((state) => {
      const nodes = state.nodes.map((n) => ({ ...n, selected: n.id === nodeId }))
      const edges = state.edges.map((e) => ({ ...e, selected: false }))
      return { nodes, edges, selectedNodes: nodes.filter((n) => n.selected), selectedEdges: [] }
    })
  },
  selectEdge: (edgeId) => {
    set((state) => {
      const nodes = state.nodes.map((n) => ({ ...n, selected: false }))
      const edges = state.edges.map((e) => ({ ...e, selected: e.id === edgeId }))
      return { nodes, edges, selectedNodes: [], selectedEdges: edges.filter((e) => e.selected) }
    })
  },

  // ── Bulk node data update (applies patch to all selected nodes) ──
  updateSelectedNodesData: (newData) => {
    const { selectedNodes } = get()
    const selectedIds = new Set(selectedNodes.map((n) => n.id))
    set((state) => ({
      nodes: state.nodes.map((n) =>
        selectedIds.has(n.id) ? { ...n, data: { ...n.data, ...newData } } : n
      ),
    }))
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  // ── Copy / Paste ──
  copySelected: () => {
    const { selectedNodes, nodes, edges } = get()
    // Copying a frame copies its contents too.
    const selectedNodeIds = expandWithDescendants(nodes, selectedNodes.map((n) => n.id))
    const copiedNodes = nodes.filter((n) => selectedNodeIds.has(n.id))
    const copiedEdges = edges.filter(
      (e) => selectedNodeIds.has(e.source) && selectedNodeIds.has(e.target)
    )
    set({ clipboard: { nodes: copiedNodes, edges: copiedEdges } })
  },

  paste: () => {
    const { clipboard } = get()
    if (!clipboard?.nodes?.length) return
    const idMap = {}
    const ts = Date.now()
    const newNodes = cloneNodes(clipboard.nodes, idMap).map((n) => ({ ...n, selected: true }))
    const newEdges = clipboard.edges.map((e) => ({
      ...e,
      id: `e_${ts}_${Math.random().toString(36).slice(2, 6)}`,
      source: idMap[e.source],
      target: idMap[e.target],
      selected: true,
    }))
    set((state) => ({
      nodes: dropDanglingGroupIds([...state.nodes.map((n) => ({ ...n, selected: false })), ...newNodes]),
      edges: [...state.edges.map((e) => ({ ...e, selected: false })), ...newEdges],
    }))
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  // ── Grouping (see src/utils/groups.js) ──
  groupSelected: () => {
    const { nodes: currentNodes, selectedNodes } = get()
    const result = groupNodes(currentNodes, new Set(selectedNodes.map((n) => n.id)))
    if (!result) return
    set((state) => ({
      nodes: result.nodes,
      edges: state.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
      selectedNodes: result.nodes.filter((n) => n.selected),
      selectedEdges: [],
    }))
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  ungroupSelected: () => {
    const { nodes: currentNodes, edges: currentEdges, selectedNodes } = get()
    const ids = new Set(selectedNodes.map((n) => n.id))
    const result = ungroupNodes(currentNodes, currentEdges, ids)
    if (!result) return
    set({
      nodes: result.nodes,
      edges: result.edges,
      selectedNodes: result.nodes.filter((n) => n.selected),
      selectedEdges: [],
    })
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  // Dragging never takes a shape out of its group, so this is the way out.
  removeSelectedFromGroup: () => {
    const { selectedNodes } = get()
    const ids = new Set(selectedNodes.filter((n) => n.data?.groupId).map((n) => n.id))
    if (!ids.size) return
    set((state) => ({
      // The frame it left shrinks to the members that remain.
      nodes: fitFramesToContents(removeFromGroup(state.nodes, ids), framesOf(state.nodes, ids)),
    }))
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  // ── Align ──
  alignNodes: (type) => {
    const { selectedNodes, nodes: currentNodes } = get()
    if (selectedNodes.length < 2) return
    const selectedIds = new Set(selectedNodes.map((n) => n.id))
    const sel = currentNodes.filter((n) => selectedIds.has(n.id))
    const getW = (n) => n.measured?.width  || n.width  || 160
    const getH = (n) => n.measured?.height || n.height || 80

    let ref
    if (type === 'left')     ref = Math.min(...sel.map((n) => n.position.x))
    if (type === 'center-h') ref = (Math.min(...sel.map((n) => n.position.x)) + Math.max(...sel.map((n) => n.position.x + getW(n)))) / 2
    if (type === 'right')    ref = Math.max(...sel.map((n) => n.position.x + getW(n)))
    if (type === 'top')      ref = Math.min(...sel.map((n) => n.position.y))
    if (type === 'center-v') ref = (Math.min(...sel.map((n) => n.position.y)) + Math.max(...sel.map((n) => n.position.y + getH(n)))) / 2
    if (type === 'bottom')   ref = Math.max(...sel.map((n) => n.position.y + getH(n)))

    set((state) => ({
      nodes: state.nodes.map((n) => {
        if (!selectedIds.has(n.id)) return n
        const w = getW(n), h = getH(n)
        const pos = { ...n.position }
        if (type === 'left')     pos.x = ref
        if (type === 'center-h') pos.x = ref - w / 2
        if (type === 'right')    pos.x = ref - w
        if (type === 'top')      pos.y = ref
        if (type === 'center-v') pos.y = ref - h / 2
        if (type === 'bottom')   pos.y = ref - h
        return { ...n, position: pos }
      }),
    }))
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  // ── Stacking order ──
  bringToFront: () => {
    const { selectedNodes, nodes: currentNodes } = get()
    if (!selectedNodes.length) return
    const maxZ = Math.max(0, ...currentNodes.map((n) => n.zIndex || 0))
    set((state) => ({
      nodes: state.nodes.map((n) =>
        selectedNodes.some((s) => s.id === n.id) ? { ...n, zIndex: maxZ + 1 } : n
      ),
    }))
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  sendToBack: () => {
    const { selectedNodes, nodes: currentNodes } = get()
    if (!selectedNodes.length) return
    const minZ = Math.min(0, ...currentNodes.map((n) => n.zIndex || 0))
    set((state) => ({
      nodes: state.nodes.map((n) =>
        selectedNodes.some((s) => s.id === n.id) ? { ...n, zIndex: minZ - 1 } : n
      ),
    }))
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  bringForward: () => {
    const { selectedNodes } = get()
    if (!selectedNodes.length) return
    set((state) => ({
      nodes: state.nodes.map((n) =>
        selectedNodes.some((s) => s.id === n.id) ? { ...n, zIndex: (n.zIndex || 0) + 1 } : n
      ),
    }))
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },

  sendBackward: () => {
    const { selectedNodes } = get()
    if (!selectedNodes.length) return
    set((state) => ({
      nodes: state.nodes.map((n) =>
        selectedNodes.some((s) => s.id === n.id) ? { ...n, zIndex: (n.zIndex || 0) - 1 } : n
      ),
    }))
    get()._pushHistory()
    const { id, nodes, edges, name, viewport } = get()
    debouncedSave(id, { name, nodes, edges, viewport })
  },
}))

export default useDiagramStore
