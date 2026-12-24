// The `image` block: a picture file on this machine (a screenshot, a photo), as PNG bytes.
export type Img = { png: string; width: number; height: number } | { error: string }

// Bytes, never the path, go to the terminal: inside tmux it draws nothing else.
// $1 path, $2 most bytes. macOS converts any format with sips and tries smaller sizes until it fits;
// elsewhere only a PNG that already fits is read. Exit 3: no such file. Exit 4: not a picture, or too large.
const READ = `case "$1" in "~/"*) f="$HOME/\${1#??}";; *) f="$1";; esac
[ -f "$f" ] && [ -r "$f" ] || exit 3
d=$(mktemp -d) || exit 1
trap 'rm -rf "$d"' EXIT
fits() { [ "$(wc -c < "$1")" -le "$2" ]; }
if command -v sips >/dev/null 2>&1; then
  side=$(sips -g pixelWidth -g pixelHeight "$f" 2>/dev/null | awk '/pixel(Width|Height)/ { if ($2 + 0 > m) m = $2 + 0 } END { print m + 0 }')
  [ "$side" -gt 0 ] || exit 4
  for max in 2000 1400 1000 700 400; do
    [ "$side" -gt "$max" ] || max=$side
    sips -s format png -Z "$max" "$f" --out "$d/o.png" >/dev/null 2>&1 || exit 4
    if fits "$d/o.png" "$2"; then base64 < "$d/o.png"; exit; fi
  done
  exit 4
fi
fits "$f" "$2" || exit 4
base64 < "$f"`
const OPEN = 'case "$1" in "~/"*) f="$HOME/${1#??}";; *) f="$1";; esac; [ -f "$f" ] || exit 3; open "$f"'

// Read once, when the tool runs: a drawing may not start a process with what the model wrote, and it
// is cancelled by the next one. What a call showed stays as it was even if the file changes later.
const KEEP = 12
const shown = new Map<string, Map<string, Img>>()
export const imagesOf = (id: string) => shown.get(id)

export async function loadImages($: any, id: string, paths: string[], maxBytes: number): Promise<Map<string, Img>> {
  const imgs = new Map<string, Img>()
  const each = Math.floor(maxBytes / Math.max(1, paths.length))
  await Promise.all(paths.map(async p => { imgs.set(p, await readImage($, p, each)) }))
  shown.set(id, imgs)
  while (shown.size > KEEP) shown.delete(shown.keys().next().value!)
  return imgs
}

async function readImage($: any, path: string, maxBytes: number): Promise<Img> {
  if (!/^(\/|~\/)/.test(path)) return { error: 'absolute path needed' }
  try {
    const r = await $.process.run(['sh', '-c', READ, 'visual', path, String(maxBytes)], { cwd: '/', timeoutMs: 15_000 })
    if (r.exitCode === 3) return { error: 'file not found' }
    const png = r.exitCode === 0 && !r.isStdoutTruncated ? String(r.stdout).replace(/\s+/g, '') : ''
    if (!png.startsWith('iVBORw0KGgo')) return { error: 'not a picture, or too large' }
    // Width and height: two big-endian numbers at byte 16 of every PNG.
    const head = atob(png.slice(0, 32))
    const u32 = (at: number) => [0, 1, 2, 3].reduce((n, k) => n * 256 + head.charCodeAt(at + k), 0)
    const width = u32(16), height = u32(20)
    return width && height ? { png, width, height } : { error: 'not a picture, or too large' }
  } catch (err) {
    return { error: String((err as Error)?.message ?? err).slice(0, 100) }
  }
}

export async function openFile($: any, path: string): Promise<boolean> {
  try {
    return (await $.process.run(['sh', '-c', OPEN, 'visual', path], { cwd: '/', timeoutMs: 15_000 })).exitCode === 0
  } catch {
    return false
  }
}
