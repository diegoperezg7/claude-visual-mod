// Minimal types for the beautiful-mermaid bundle the mod uses.
export function renderMermaidSVG(
  text: string,
  options?: { bg?: string; fg?: string; accent?: string; line?: string; muted?: string; transparent?: boolean; font?: string },
): string
export function renderMermaidASCII(text: string, options?: { colorMode?: 'none'; useAscii?: boolean }): string
