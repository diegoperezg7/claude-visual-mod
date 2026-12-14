# How hooks/vendor/mermaid.js is built

beautiful-mermaid 1.1.3 with its `src/elk-instance.ts` replaced by `vendor-src/elk-instance.ts`
(an adapter to @dagrejs/dagre 3.1.5): ELK does not fit the 1 MiB per-file limit for mods.

1. Fetch beautiful-mermaid 1.1.3, entities 7.0.1, @dagrejs/dagre 3.1.5 and @dagrejs/graphlib 4.1.0 into `node_modules/`.
2. Copy `node_modules/beautiful-mermaid/src` and replace `src/elk-instance.ts` with the one in this folder.
3. Put `export { renderMermaidSVG, renderMermaidASCII } from "./src/index.ts"` in `entry.js`.
4. `npx esbuild@0.25.0 entry.js --bundle --format=esm --platform=neutral --main-fields=module,main --minify --outfile=mermaid.js`

# How hooks/logos.ts is built

`node vendor-src/logos.mjs <simple-icons package dir> <svg dir> [<lobehub icons dir>]`

- `<simple-icons package dir>`: `npm pack simple-icons` unpacked (built with 16.41.0). The list of slugs is in the script.
- `<svg dir>`: full-color SVGs from svgl for brands Simple Icons does not carry (Microsoft and Office, Azure, AWS, OpenAI, Slack, Salesforce, Java, C#, PDF), named `<slug>-light.svg`.
- `<lobehub icons dir>` (optional): `npm pack @lobehub/icons-static-svg` unpacked (built with 1.107.0, MIT). With it the script also writes `logos/<c>.json`, the catalog: LobeHub's color marks for AI providers and models first, then every Simple Icons brand (titles and aliases point to it), then LobeHub's one-color marks.

Near-black marks are drawn in the mod's gray so they read on dark themes.
