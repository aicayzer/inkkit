const listMarker = /(?:[-*+]|\d{1,9}[.)])(?=[ \t])/g

export function gutterAt(text: string, offset: number): string {
  const line = text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset)
  const leading = /^(?:[ \t]|>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))*/.exec(line)![0]
  return leading.replace(listMarker, (marker) => ' '.repeat(marker.length))
}
