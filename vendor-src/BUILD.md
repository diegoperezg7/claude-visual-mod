# How hooks/vendor/mermaid.js is built

beautiful-mermaid 1.1.3 with its `src/elk-instance.ts` replaced by `vendor-src/elk-instance.ts`
(an adapter to @dagrejs/dagre 3.1.5): ELK does not fit the 1 MiB per-file limit for mods.

1. Fetch beautiful-mermaid 1.1.3, entities 7.0.1, @dagrejs/dagre 3.1.5 and @dagrejs/graphlib 4.1.0 into `node_modules/`.
2. Copy `node_modules/beautiful-mermaid/src` and replace `src/elk-instance.ts` with the one in this folder.
3. Put `export { renderMermaidSVG, renderMermaidASCII } from "./src/index.ts"` in `entry.js`.
4. `npx esbuild@0.25.0 entry.js --bundle --format=esm --platform=neutral --main-fields=module,main --minify --outfile=mermaid.js`
