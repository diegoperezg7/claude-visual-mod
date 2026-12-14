# Como se genera hooks/vendor/mermaid.js

beautiful-mermaid 1.1.3 con su `src/elk-instance.ts` sustituido por `vendor-src/elk-instance.ts`
(adaptador a @dagrejs/dagre 3.1.5): ELK no cabe en el limite de 1 MiB por fichero de los mods.

1. Bajar beautiful-mermaid 1.1.3, entities 7.0.1, @dagrejs/dagre 3.1.5 y @dagrejs/graphlib 4.1.0 a `node_modules/`.
2. Copiar `node_modules/beautiful-mermaid/src` y reemplazar `src/elk-instance.ts` por el de esta carpeta.
3. `export { renderMermaidSVG, renderMermaidASCII } from "./src/index.ts"` en `entry.js`.
4. `npx esbuild@0.25.0 entry.js --bundle --format=esm --platform=neutral --main-fields=module,main --minify --outfile=mermaid.js`
