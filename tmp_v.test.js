import { it } from 'vitest'
import { importMermaid } from './src/utils/converters/mermaid.js'
const diagram = `sequenceDiagram
  participant A
  participant B
  participant C
  rect rgb(240,248,255)
    Note over A,C: Onboarding Flow
    A->>B: This is a fairly long first action message that wraps to two lines
    B->>C: Short
    A->>C: Another fairly long multiline message spanning two columns here
  end
  rect rgb(255,250,240)
    Note over A,B: Billing Flow
    A->>B: This is another long first action in the second rect that wraps two lines
    B->>A: Short
  end
`
it('verify', () => {
  const { nodes, edges } = importMermaid(diagram)
  require('fs').writeFileSync('v_out.json', JSON.stringify({ nodes, edges }))
})
