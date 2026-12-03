import { copyFile } from 'node:fs/promises'

await copyFile(
  'dist/THIRD-PARTY-NOTICES.txt',
  'dist/THIRD-PARTY-NOTICES-FULL.txt',
)
