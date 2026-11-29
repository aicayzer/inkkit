export const sample = `# Launch notes

Edit anything here, as you would in any editor. Then switch to **Markdown**: the file underneath is *exactly* what your app saves, down to the [spelling you chose](https://inkkit.withmarfa.com/concepts/preservation).

* [x] Write the announcement
* [ ] Check the ==pricing table==
* [ ] Send it to __Sam__

| Plan | Seats | Price |
| :--- | ---: | ---: |
| Solo | 1 | $8 |
| Team | 5 | $24 |

> [!TIP]
> Type \`/\` on an empty line for more blocks, or paste a table from a spreadsheet.

## Code and diagrams

\`\`\`ts
editor.loadDocument({
  documentId: 'launch',
  generation: 1,
  format: 'md',
  text,
})
\`\`\`

\`\`\`mermaid
flowchart LR
  Load --> Edit --> Save
\`\`\`
`
