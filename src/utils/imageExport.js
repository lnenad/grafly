import { getNodesBounds } from '@xyflow/react'
import { toPng } from 'html-to-image'

const PADDING = 40 // flow-coordinate pixels around the diagram
const SCALE = 2    // 2× for crispness on high-DPI screens

function getContentBounds(nodes) {
  const nb = getNodesBounds(nodes)
  let minX = nb.x,             minY = nb.y
  let maxX = nb.x + nb.width,  maxY = nb.y + nb.height

  // getBBox() on the SVG container is unreliable; query individual edge paths
  // (the class BaseEdge puts on each <path>) — their bounding boxes are in the
  // same flow coordinate space as the node positions.
  const edgePaths = document.querySelectorAll('.react-flow__edge-path')
  for (const path of edgePaths) {
    try {
      const bb = path.getBBox()
      minX = Math.min(minX, bb.x)
      minY = Math.min(minY, bb.y)
      maxX = Math.max(maxX, bb.x + bb.width)
      maxY = Math.max(maxY, bb.y + bb.height)
    } catch {
      // ignore hidden / zero-size paths
    }
  }

  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

export async function exportAsPng(nodes, diagramName, isDark) {
  const viewport = document.querySelector('.react-flow__viewport')
  if (!viewport) return

  const bounds = getContentBounds(nodes)
  const imageWidth  = (bounds.width  + PADDING * 2) * SCALE
  const imageHeight = (bounds.height + PADDING * 2) * SCALE
  const translateX  = (-bounds.x + PADDING) * SCALE
  const translateY  = (-bounds.y + PADDING) * SCALE

  const dataUrl = await toPng(viewport, {
    backgroundColor: isDark ? '#111827' : '#ffffff',
    width: imageWidth,
    height: imageHeight,
    skipFonts: true,
    style: {
      width: `${imageWidth}px`,
      height: `${imageHeight}px`,
      transform: `translate(${translateX}px, ${translateY}px) scale(${SCALE})`,
    },
  })

  const a = document.createElement('a')
  a.href = dataUrl
  a.download = `${diagramName || 'diagram'}.png`
  a.click()
}
