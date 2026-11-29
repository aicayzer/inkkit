/** The home page's opening: what InkKit is, and the two ways in. */
export function Hero() {
  return (
    <div className="not-prose mb-8 mt-2 sm:mt-6">
      <h1 className="text-[2rem] leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">
        Markdown that stays exactly as written.
      </h1>
      <p className="mt-4 max-w-[38rem] text-lg leading-relaxed text-fd-muted-foreground text-pretty">
        InkKit is a Markdown editor for web pages and web views. People edit
        formatted text, and your app saves the Markdown, unchanged wherever they
        didn&apos;t edit it.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <a
          href="/quickstart"
          className="rounded-lg bg-fd-primary px-4 py-2 text-sm font-medium text-fd-primary-foreground transition-opacity hover:opacity-90"
        >
          Get started
        </a>
        <code className="rounded-lg border bg-fd-card px-3 py-2 font-mono text-xs text-fd-muted-foreground sm:text-[0.8125rem]">
          npm install --save-exact @withmarfa/inkkit
        </code>
      </div>
    </div>
  )
}
