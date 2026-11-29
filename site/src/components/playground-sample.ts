export const sample = `# A note that stays yours

Edit this as you would in any editor, then switch to **Markdown** to see the file underneath. It is what your app saves, down to the \`*\` bullets and the blank lines you didn't touch.

> [!TIP]
> Type \`/\` on an empty line for blocks, or paste a table from a spreadsheet.

## This week

* [x] Draft the launch note
* [ ] Check the ==pricing table==
* [ ] Send it to __Sam__

| Plan | Seats | Price |
| :--- | ---: | ---: |
| Solo | 1 | $8 |
| Team | 5 | $24 |

\`\`\`ts
const editor = await InkKitEditor.mount(root, { changed })
\`\`\`

\`\`\`mermaid
flowchart LR
  Load --> Edit --> Save
\`\`\`

The saved file opens unchanged in any other app.[^1]

[^1]: An edit rewrites only the blocks it touches.
`
