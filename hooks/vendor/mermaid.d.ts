// Tipos minimos del bundle de beautiful-mermaid que usa el mod.
export function renderMermaidSVG(
  text: string,
  options?: { bg?: string; fg?: string; accent?: string; line?: string; muted?: string; transparent?: boolean; font?: string },
): string
export function renderMermaidASCII(text: string, options?: { colorMode?: 'none'; useAscii?: boolean }): string
