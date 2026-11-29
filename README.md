# InkKit

A Markdown editor for web pages and for apps that host a web view. People edit formatted text, and your app saves the Markdown as it was written: an unedited document is saved unchanged, and an edit rewrites only the blocks it touches.

<details>
<summary>How InkKit preserves Markdown</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/how-inkkit-works-dark.svg">
  <img src="docs/images/how-inkkit-works.svg" alt="InkKit keeps unchanged source and checks edited blocks before your app saves them.">
</picture>

</details>

## Get started

```sh
npm install @withmarfa/inkkit
```

```ts
import { InkKitEditor } from '@withmarfa/inkkit'
import '@withmarfa/inkkit/style.css'

const editor = await InkKitEditor.mount(document.getElementById('editor')!, {
  changed() {},
  error(error) {
    console.error(error.code, error.message)
  },
})

editor.loadDocument({
  documentId: 'note',
  generation: 1,
  format: 'md',
  text: '# Hello\n\nStart writing.\n',
})

const { text } = editor.snapshot(1)
```

## Documentation

[inkkit.withmarfa.com](https://inkkit.withmarfa.com) covers how InkKit works, integration guides and the API reference, with a Markdown copy of each page and [`llms.txt`](https://inkkit.withmarfa.com/llms.txt) for agents.

## License

[MIT](LICENSE). Third-party notices are in [NOTICE](NOTICE).
