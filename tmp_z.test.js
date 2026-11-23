import { it } from 'vitest'
import { importMermaid } from './src/utils/converters/mermaid.js'
const diagram = `sequenceDiagram
    actor Provider
    participant FE as Moxie Frontend
    participant BE as Moxie Backend
    participant TF as Twofold Partner API

    rect rgb(240, 248, 255)
    Note over Provider,TF: 1 — Provider links their Twofold account (OAuth)
    Provider->>FE: Click "Connect Twofold"
    FE->>BE: twofoldOauthUrlV2 query
    BE->>TF: Build signed consent URL (partner key, PKCE)
    BE-->>FE: Consent URL
    end

    rect rgb(255, 250, 240)
    Note over Provider,BE: 2 — Activate seats
    Provider->>BE: This is a really long message that would normally wrap into many lines
    BE->>TF: PUT access-level
    end
`
it('verify', () => {
  const { nodes, edges } = importMermaid(diagram)
  require('fs').writeFileSync('z_out.json', JSON.stringify({ nodes, edges }))
})
