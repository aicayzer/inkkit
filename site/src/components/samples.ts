/** A sample document for the editor, with a short name for the picker. */
export type Sample = { id: string; label: string; text: string }

// The Welcome sample holds what the themes change: a heading, links, task
// checkboxes, a callout and highlighted code.
const welcome = `# Write here

This is InkKit. Edit anything, then look at the Markdown: only what you change is rewritten. Everything else stays *exactly* as it was typed, down to the __spelling__ of each mark.

## Try it

* [ ] Tick this box
* [ ] Change a word in this line
* [ ] Type \`/\` on an empty line to add a block

> [!NOTE]
> Paste a few cells from a spreadsheet, and they arrive as a Markdown table.

Notes can carry ==highlights==, footnotes[^1], [links](https://inkkit.withmarfa.com) and code that keeps its language:

\`\`\`js
function greet(name) {
  return \`Hello, \${name}\`
}
\`\`\`

[^1]: A footnote stays where you wrote it, at the end of the file.
`

const table = `# Spring orders

| Plant     | Pots | Price |
| :-------- | ---: | ----: |
| Lavender  |   12 |   $36 |
| Rosemary  |    8 |   $24 |
| Thyme     |   20 |   $40 |
| Sage      |    6 |   $21 |
| Mint      |   15 |   $30 |

Edit a cell, and only its text changes. InkKit doesn't pad the table again, so that row's pipes can fall out of line while every other row stays as typed. The alignment row, \`:---\` and \`---:\`, stays as written.

## Delivery

| Day       | Window        |
| :-------- | :------------ |
| Tuesday   | 8 am to noon  |
| Friday    | 1 pm to 5 pm  |

This table is a block of its own, so an edit to the first one leaves it as it is, byte for byte.
`

const code = `# Mount the editor

Mount InkKit on an empty element, and save its Markdown when it changes:

\`\`\`ts
import { InkKitEditor } from '@withmarfa/inkkit'
import '@withmarfa/inkkit/style.css'

const editor = await InkKitEditor.mount(element, {
  changed: (snapshot) => save(snapshot.text),
})

editor.loadDocument({
  documentId: 'notes',
  generation: 1,
  format: 'md',
  text: await read('notes.md'),
})
\`\`\`

Inline code like \`loadDocument()\` reads as code, and a fenced block keeps its language.

## Styles too

\`\`\`css
.editor {
  --inkkit-font-size: 16px;
  --inkkit-reading-width: 42rem;
}
\`\`\`
`

const diagram = `# How a note is saved

\`\`\`mermaid
flowchart TD
  Open[Open a note] --> Edit
  Edit --> Changed{Changed?}
  Changed -- Yes --> Save[Rewrite those blocks]
  Changed -- No --> Keep[Keep every byte]
\`\`\`

Diagrams are written in Mermaid and drawn as you type. Edit the source above, such as a label, and the diagram redraws.

## A sequence

\`\`\`mermaid
sequenceDiagram
  App->>InkKit: loadDocument
  InkKit-->>App: changed
  App->>App: save the text
\`\`\`
`

export const samples: readonly Sample[] = [
  { id: 'welcome', label: 'Welcome', text: welcome },
  { id: 'table', label: 'Table', text: table },
  { id: 'code', label: 'Code', text: code },
  { id: 'diagram', label: 'Diagram', text: diagram },
]
