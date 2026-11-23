import { useCallback, useMemo, useEffect } from 'react'
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ConnectionMode,
  useReactFlow,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import ShapeNode from './nodes/ShapeNode'
import CustomEdge from './edges/CustomEdge'
import useDiagramStore from '../store/diagramStore'
import { COLOR_PRIMARY } from '../utils/styleConstants'
import { layerNodesForRender, layerEdgesForRender } from '../utils/groups'

const isTouchDevice = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

const nodeTypes = { shape: ShapeNode }
const edgeTypes = { custom: CustomEdge }

function CanvasInner({ onContextMenu }) {
  const isDark = useDiagramStore((s) => s.isDark)
  const {
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    onViewportChange,
    onSelectionChange,
    addNode,
    deleteSelected,
    selectNode,
    selectEdge,
    selectedNodes,
    selectedEdges,
    showMinimap,
    showGrid,
    snapToGrid,
    gridSize,
    edgeType,
    viewport,
    fitViewTrigger,
  } = useDiagramStore()

  const reactFlowInstance = useReactFlow()

  // Keep every group frame beneath its own contents (and its connectors),
  // even while the frame is selected.
  const renderNodes = useMemo(() => layerNodesForRender(nodes), [nodes])
  const renderEdges = useMemo(() => layerEdgesForRender(edges, renderNodes), [edges, renderNodes])

  // Fit all nodes into view when triggered (e.g. after loading a shared diagram)
  useEffect(() => {
    if (fitViewTrigger === 0) return
    const id = requestAnimationFrame(() => {
      reactFlowInstance.fitView({ padding: 0.15, duration: 300 })
    })
    return () => cancelAnimationFrame(id)
  }, [fitViewTrigger, reactFlowInstance])

  const onDragOver = useCallback((e) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }, [])

  const onDrop = useCallback((e) => {
    e.preventDefault()
    const payload = e.dataTransfer.getData('application/grafly-shape')
    if (!payload) return

    const shapeData = JSON.parse(payload)
    const position  = reactFlowInstance.screenToFlowPosition({ x: e.clientX, y: e.clientY })

    addNode({
      id:   `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: 'shape',
      position: {
        x: position.x - shapeData.defaultWidth  / 2,
        y: position.y - shapeData.defaultHeight / 2,
      },
      data:   { ...shapeData.defaultData },
      width:  shapeData.defaultWidth,
      height: shapeData.defaultHeight,
    })
  }, [reactFlowInstance, addNode])

  const onKeyDown = useCallback((e) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (document.activeElement.tagName === 'TEXTAREA' || document.activeElement.tagName === 'INPUT') return
      deleteSelected()
    }
  }, [deleteSelected])

  const defaultEdgeOptions = useMemo(() => ({
    type: 'custom',
    data: {
      label:     '',
      edgeStyle: 'solid',
      edgeColor: '#9CA3AF',
      edgeWidth: 2,
      arrowType: 'filled',
      pathType:  edgeType,
    },
  }), [edgeType])

  return (
    <div
      className="w-full h-full"
      onDragOver={onDragOver}
      onDrop={onDrop}
      onKeyDown={onKeyDown}
      tabIndex={0}
      style={{ outline: 'none' }}
    >
      <ReactFlow
        nodes={renderNodes}
        edges={renderEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onSelectionChange={onSelectionChange}
        defaultEdgeOptions={defaultEdgeOptions}
        defaultViewport={viewport}
        onViewportChange={onViewportChange}
        snapToGrid={snapToGrid}
        snapGrid={[gridSize, gridSize]}
        deleteKeyCode={null}
        multiSelectionKeyCode="Shift"
        selectionKeyCode={null}
        selectionOnDrag={true}
        panOnDrag={[1]}
        panActivationKeyCode="Shift"
        fitView={nodes.length === 0}
        minZoom={0.1}
        maxZoom={4}
        nodesDraggable
        nodesConnectable
        elementsSelectable
        connectionMode={ConnectionMode.Loose}
        connectOnClick={false}
        // Selecting must never change the stacking order (React Flow would
        // otherwise lift selected nodes/edges 1000 layers up, so e.g. selecting
        // a bottom shape put it over unselected shapes stacked above it).
        elevateEdgesOnSelect={false}
        elevateNodesOnSelect={false}
        onNodeContextMenu={(e, node) => {
          e.preventDefault()
          if (!selectedNodes.some((n) => n.id === node.id)) selectNode(node.id)
          onContextMenu(e.clientX, e.clientY)
        }}
        onEdgeContextMenu={(e, edge) => {
          e.preventDefault()
          if (!selectedEdges.some((ed) => ed.id === edge.id)) selectEdge(edge.id)
          onContextMenu(e.clientX, e.clientY)
        }}
        onPaneContextMenu={(e) => { e.preventDefault(); onContextMenu(e.clientX, e.clientY) }}
        // With several nodes selected, React Flow covers them with its own
        // selection box; right-clicks inside it arrive here, not on a node.
        // The selection is already current, so just open the menu.
        onSelectionContextMenu={(e) => { e.preventDefault(); onContextMenu(e.clientX, e.clientY) }}
      >
        {showGrid && (
          <Background variant={BackgroundVariant.Dots} gap={gridSize} size={1.5} color={isDark ? '#374151' : '#D1D5DB'} />
        )}
        <Controls showInteractive={false} style={{ bottom: 24, left: 24 }} />
        {showMinimap && (
          <MiniMap
            nodeColor={(n) => n.data?.fillColor || '#EEF2FF'}
            nodeStrokeColor={() => COLOR_PRIMARY}
            nodeStrokeWidth={2}
            style={{ bottom: 24, right: 24 }}
            zoomable
            pannable
          />
        )}
      </ReactFlow>

      {nodes.length === 0 && (
        <div style={{
          position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', gap: 12,
        }}>
          <div style={{ fontSize: 40, opacity: 0.18 }}>⬡</div>
          <p style={{ fontSize: 14, color: '#9CA3AF', fontWeight: 500 }}>
            {isTouchDevice ? 'Tap a shape in the panel to add it' : 'Drag shapes from the panel to get started'}
          </p>
          <p style={{ fontSize: 12, color: '#D1D5DB' }}>
            {isTouchDevice ? 'Then drag handles to connect shapes' : 'Then drag between handles to connect shapes'}
          </p>
        </div>
      )}
    </div>
  )
}

export default CanvasInner
