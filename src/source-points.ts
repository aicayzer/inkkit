export interface SourcePoint {
  line: number
  column: number
  offset: number
}

// Found by bisecting the line starts, which are listed on first use, so each point costs the logarithm of the number of lines and not the length of the text before it.
export function sourcePoints(source: string): (offset: number) => SourcePoint {
  let starts: number[] | undefined
  return (offset) => {
    if (!starts) {
      starts = [0]
      for (
        let at = source.indexOf('\n');
        at >= 0;
        at = source.indexOf('\n', at + 1)
      )
        starts.push(at + 1)
    }
    let low = 0
    let high = starts.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (starts[middle]! <= offset) low = middle
      else high = middle - 1
    }
    return { line: low + 1, column: offset - starts[low]! + 1, offset }
  }
}
