<div align="center">

<img src="docs/claude-code.svg" alt="Claude Code" width="72" height="72">

# Claude Visual

**Charts, diagrams, tables, icons and official logos in Claude Code replies.**
A Claude Code mod: SVG in VS Code and in the Code tab of Claude Desktop, pictures in terminals that draw them (kitty, Ghostty), text elsewhere.

![Claude Code](https://img.shields.io/badge/Claude_Code-mod-D97757?logo=claudecode&logoColor=white)
![VS Code](https://img.shields.io/badge/VS_Code-supported-007ACC?logo=visualstudiocode&logoColor=white)
![Mermaid](https://img.shields.io/badge/Mermaid-9_diagram_types-FF3670?logo=mermaid&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-mod-3178C6?logo=typescript&logoColor=white)
![Lucide](https://img.shields.io/badge/Lucide-48_icons-F56565?logo=lucide&logoColor=white)
![Logos](https://img.shields.io/badge/official_logos-3800+-111111?logo=simpleicons&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-10b981)

</div>

---

## What it does

It gives Claude a tool, `show`, that draws a visual under its reply whenever content reads better seen than read. By default Claude designs each visual for its content as an SVG (with official logos), and falls back to the fixed blocks below when a plain chart is all it needs. A designed visual costs roughly 1,500 to 4,000 output tokens; a fixed block, where Claude only sends the data, 100 to 400. Either way Claude only gets the word "Shown." back.

Every chart can be saved or copied as SVG (and PNG) from Desktop, VS Code or the terminal, and in Claude Desktop hovering a chart shows its exact values.

It works in English and Spanish: Claude writes the labels in the language you write in and sets `lang`, which also switches the mod's own strings and number format (15,000 or 15.000).

### Charts

![Charts](docs/charts.png)

### Diagrams

![Diagrams](docs/diagrams.png)

### Icons (Lucide)

![Icons](docs/icons.png)

### Official logos

Bundled, no network needed. Claude puts them next to every technology or brand it names, in fixed blocks (`icon`) and in the visuals it designs (`<logo name="..."/>`). About 3,800 in all: every language, library, framework, database, cloud, DevOps and office tool from Simple Icons, and the AI providers and models from LobeHub (`openai`, `claude`, `gemini`, `deepseek`, `qwen`, `mistral`, `grok`...). Model names lead to their maker (`chatgpt`, `sonnet`, `llama`), and `Node.js` or `nodejs` both work. The 119 below are in the module; the rest are read from `logos/` the first time a visual names one.

![Official logos](docs/logos.png)

### In the terminal

In a terminal that draws pictures (kitty, Ghostty) and with [`rsvg-convert`](https://gitlab.gnome.org/GNOME/librsvg) installed (`brew install librsvg`), every block but plain text is a picture: charts, diagrams and designed visuals look as in VS Code, and KPI cards, tables, progress, comparisons and boards are drawn as pictures too, each as wide as the panel (within the window's height) and redrawn when the window is resized. If a picture cannot be made, the chart stays as text with the reason in a dim line under it. Anywhere else it is drawn as text:

```
Login    ████████████████████████████ 100
Payments █████████████████████ 75
Reports  ███████████ 40

Design ████████                     01/12→10/12
Build         █████████████████████ 08/12→31/12

 ┌───────┐        ┌─────┐
 │ Front │        │ API │
 └───┬───┘        └──┬──┘
     │  POST /auth   │
     │───────────────▶
     │      JWT      │
     ◀╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌│
```

**Inside tmux** pictures need tmux 3.3 or later with these two lines in `~/.tmux.conf`, and Claude Code started again after setting them:

```
set -g allow-passthrough on
set -g focus-events on
```

---

## Install

### Option A: as a plugin (recommended)

In a Claude Code session in the terminal:

```
/plugin install visual --marketplace diegoperezg7/claude-visual-mod
```

Answer `y` to add the marketplace and pick the scope (user, for every project). Update it with `/plugin update visual`.

### Option B: from a local clone

```bash
git clone https://github.com/diegoperezg7/claude-visual-mod.git ~/claude-visual-mod
```

Then, in `~/.claude/settings.json`, under `env` (separate several paths with `:`):

```json
"CLAUDE_CODE_PLUGIN_DIRS": "/Users/<you>/claude-visual-mod"
```

For a single session without touching the settings: `claude --plugin-dir ~/claude-visual-mod`.

> Use only one of the two options: with both, the mod loads twice.

### Check it works

1. Start a new session (in VS Code: `Cmd+Shift+P`, "Developer: Reload Window").
2. `/mcp` should list `mcp__visual__show`.
3. Try: *"With the visual tool, show the architecture of a React app with a FastAPI backend on Docker, PostgreSQL and OpenAI."* Claude should design the visual with the official logos.
4. And a fixed block: *"Using the visual tool and made-up data: a donut of tasks, a December timeline and a login sequence diagram."*

---

## Blocks

| Block | Use it for | VS Code / Desktop | Terminal without pictures |
|---|---|---|---|
| `kpi` | Key figures with change, icon, color and trend sparkline | Cards | Cards with `▁▄█` trend |
| `bars` | Comparing values, with a traffic-light `tone` | SVG | `█` bars |
| `line` | One or more series over time | SVG | `▁▄█` sparkline |
| `gbars` | Grouped or stacked bars | SVG | Values per group |
| `donut` | Share of a total | SVG | Bars with % |
| `gantt` | Timeline with dates or numbers | SVG | Offset bars |
| `heatmap` | Intensity matrix | SVG | `░▒▓█` shades |
| `table` | Table; status cells get a traffic-light dot | Table | Table or list |
| `progress` | Progress, colored automatically | Bar | Bar |
| `compare` | Option A versus B | Cards | Cards |
| `board` | Status board: columns by state with cards | Columns | Columns or a list |
| `radar` | Options scored on several criteria | SVG | Bars per criterion |
| `funnel` | Stages that narrow, with conversion | SVG | Centered bars |
| `waterfall` | How a total is built up or broken down | SVG | Running total |
| `gauge` | One or a few percentages against a target | SVG | Colored bars |
| `flow` | Boxes and arrows with icons | SVG | Step list |
| `mermaid` | Sequence, state, class, ER, flowchart, xychart, pie, mindmap, timeline | SVG | Box-drawing text or list |
| `svg` | **The default.** A visual Claude designs for the content of each reply, with `<logo name="docker" .../>` for official logos | SVG (rebuilt from an allowlist, static) | Its `ascii` version |
| `image` | A real screenshot or photo on this machine, by absolute path | Desktop: the picture. VS Code: its description and a button that opens it | Its description and path |
| `text` | Markdown | Markdown | Markdown |

**Colors.** Traffic light for status and progress (green, amber, red); blue, orange, violet, pink, slate and indigo for series. Every `kpi`, `compare` item and `flow` node can take an `icon`: one of the 48 names in the icons image, or the official logo of any of about 3,800 technologies, brands and AI models (`docker`, `postgres`, `azure`, `aws`, `pytorch`, `word`, `openai`, `claude`, `deepseek`, `qwen`...). The 119 most common are in the module; the rest sit in `logos/` and are read the first time a visual names one. Logos are bundled, so they need no network. In the `svg` block scripts, event handlers, embedded documents and external links are removed before it is drawn. Status words are recognized in English and Spanish.

**Designed by default.** The tool description asks Claude to design each visual for its content (heading, key figures, the chart or diagram that fits, annotations, logos) and to fall back on a fixed block only when a plain chart is all it needs. When it does use fixed blocks, it is told which one fits which kind of data.

**Width.** SVGs shrink to the panel width; boxes in `flow` grow to their labels and wrap them to two lines, `flow` goes across up to five steps and turns vertical for longer chains or narrow panels, as `timeline` does; in VS Code and Desktop tables keep their columns and comparison cards share a row; in a narrow terminal shown as text, boards stack their columns and tables become lists. Shortened labels show in full on hover in Desktop.

**Hover (Claude Desktop only).** In the Code tab of Claude Desktop, charts are interactive: hovering a bar, point, slice, cell or task shows its exact value and dims the rest. VS Code draws charts as images, so there is no hover there. Designed `svg` visuals are always static images, on every surface: they are never put in the interactive frame.

**History pane.** `/visual` opens a side pane with every chart of the session, newest first, each with its export buttons. Useful to get back to a chart without scrolling the chat.

**Export.** Every chart has three small buttons, *Save SVG*, *Copy image* and *Zoom*, in Desktop, VS Code and the terminal (where the chart is shown as text, the SVG is still built). *Copy image* puts the picture itself on the clipboard as a 2x PNG with a white background, ready to paste into a chat, an email or a document (macOS with `rsvg-convert`); elsewhere it copies the SVG code. *Zoom* opens a 3x PNG in the system viewer (Preview on macOS), where it can be zoomed. *Save SVG* writes `visual-export/<title>-<time>.svg` in the project folder, with a white background so it pastes cleanly into emails and documents. If [`rsvg-convert`](https://gitlab.gnome.org/GNOME/librsvg) is installed (`brew install librsvg`), a 2x PNG is saved next to it. Add `visual-export/` to your project's `.gitignore` if you do not want to commit exports.

---

## Layout

```
.claude-plugin/
  plugin.json          mod manifest
  marketplace.json     enables /plugin install
hooks/
  hooks.json           module Claude Code loads
  register.tsx         the show tool, SVG generators, export and terminal version
  image.ts             reads the files of the image block
  mermaid-extra.ts     pie, mindmap and timeline parsers
types/index.d.ts       state kept for the history pane
  icons.ts             48 Lucide icons (ISC)
  logos.ts             119 bundled brand logos, generated by vendor-src/logos.mjs
logos/                 the rest of the catalog, one JSON file per first letter, read on demand
  register.test.tsx    tests: claude plugin test .
  vendor/mermaid.js    bundled beautiful-mermaid (213 KB)
vendor-src/            ELK to dagre adapter, bundle recipe and logo generator
docs/                  images for this README
```

## Development

```bash
claude plugin validate .   # manifest, module and marketplace
claude plugin test .       # 33 tests in terminal, VS Code and Desktop
```

`hooks/vendor/mermaid.js` is rebuilt with the steps in [`vendor-src/BUILD.md`](vendor-src/BUILD.md). ELK does not fit the 1 MiB per-file limit for mods, so it is replaced by [dagre](https://github.com/dagrejs/dagre).

## License

[MIT](LICENSE). Third-party code keeps its own license: [beautiful-mermaid](https://github.com/lukilabs/beautiful-mermaid) (MIT), [dagre](https://github.com/dagrejs/dagre) and graphlib (MIT), [entities](https://github.com/fb55/entities) (BSD-2-Clause), [Lucide](https://lucide.dev) (ISC). Full texts in `hooks/vendor/LICENSES.txt` and `hooks/icons.ts`. The Claude Code logo comes from [Simple Icons](https://simpleicons.org) (CC0) and is a trademark of Anthropic. Brand logos come from Simple Icons (CC0), [svgl](https://svgl.app) and [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT, AI providers and models); each is a trademark of its owner and is shown only to name its product.
