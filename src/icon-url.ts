export function iconUrl(icon: unknown, what: string): string {
  if (typeof icon !== 'string' || !icon.trim())
    throw new TypeError(`${what} needs a URL`)
  // A relative address would resolve against the stylesheet that reads the variable, not the page.
  const url = new URL(icon, document.baseURI)
  if (['http:', 'https:', 'javascript:', 'vbscript:'].includes(url.protocol))
    throw new TypeError(`${what}s must load offline`)
  if (url.protocol === 'data:' && !/^image\//i.test(url.pathname))
    throw new TypeError(`${what} data URL must be an image`)
  return url.href
}

export const cssUrl = (url: string) =>
  `url("${url.replace(/[\\"\n\r\f]/g, (character) => `\\${character.charCodeAt(0).toString(16)} `)}")`
