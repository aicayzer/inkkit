/** Declared by hand: `wrangler types` generates thousands of lines for one binding. */
declare module 'cloudflare:workers' {
  export const env: {
    ASSETS?: { fetch(request: Request): Promise<Response> }
  }
}
