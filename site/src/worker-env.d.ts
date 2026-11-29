/**
 * What the Worker reads from `cloudflare:workers`, declared by hand because
 * `wrangler types` generates thousands of lines for one binding.
 */
declare module 'cloudflare:workers' {
  export const env: {
    /** The static files, bound by `assets.binding` in `wrangler.jsonc`. */
    ASSETS?: { fetch(request: Request): Promise<Response> }
  }
}
