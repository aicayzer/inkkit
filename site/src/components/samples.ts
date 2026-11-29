/** A sample document for the editor, with a short name for the picker. */
export type Sample = { id: string; label: string; text: string }

const welcome = `# Write here

This is InkKit. Edit anything, then look at the Markdown: only the lines you change are rewritten. Everything else stays *exactly* as it was typed, down to the __spelling__ of each mark.

## Try it

* [x] Formatted editing
* [ ] Select a word and press ⌘B or Ctrl+B
* [ ] Type \`/\` on an empty line for more blocks

> [!TIP]
> Paste a table from a spreadsheet, or a link onto selected text.

Notes can carry ==highlights==, footnotes[^1] and [links](https://inkkit.withmarfa.com).

[^1]: A footnote stays where you wrote it, at the end of the file.
`

const table = `# Spring orders

| Plant | Pots | Price |
| :--- | ---: | ---: |
| Lavender | 12 | $36 |
| Rosemary | 8 | $24 |
| Thyme | 20 | $40 |

Edit any cell. The alignment row, \`:---\` and \`---:\`, stays as written.
`

const code = `# Mount the editor

Install the package, then mount it on any element:

\`\`\`ts
import { InkKitEditor } from '@withmarfa/inkkit'

const editor = await InkKitEditor.mount(element, {
  changed: (snapshot) => save(snapshot.text),
})
\`\`\`

Inline code like \`loadDocument()\` reads as code, and a fenced block keeps its language.
`

const diagram = `# How a note is saved

\`\`\`mermaid
flowchart LR
  Open[Open a note] --> Edit
  Edit --> Changed{Changed?}
  Changed -- Yes --> Save[Rewrite those lines]
  Changed -- No --> Keep[Keep every byte]
\`\`\`

Diagrams are written in Mermaid and drawn as you type. The Markdown view shows the source.
`

export const samples: readonly Sample[] = [
  { id: 'welcome', label: 'Welcome', text: welcome },
  { id: 'table', label: 'Table', text: table },
  { id: 'code', label: 'Code', text: code },
  { id: 'diagram', label: 'Diagram', text: diagram },
]
