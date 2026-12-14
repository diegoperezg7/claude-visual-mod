<div align="center">

# Claude Visual

**Respuestas de Claude Code con gráficos, diagramas, tablas e iconos.**
Un mod para Claude Code: en VS Code y en la pestaña Code de Claude Desktop dibuja SVG; en la terminal, texto con barras y cajas.

![Claude Code](https://img.shields.io/badge/Claude_Code-2.1.287%2B-D97757?logo=claude&logoColor=white)
![VS Code](https://img.shields.io/badge/VS_Code-extensi%C3%B3n_2.1.299%2B-007ACC?logo=visualstudiocode&logoColor=white)
![Mermaid](https://img.shields.io/badge/Mermaid-6_tipos-FF3670?logo=mermaid&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-mod-3178C6?logo=typescript&logoColor=white)
![Lucide](https://img.shields.io/badge/Lucide-48_iconos-F56565?logo=lucide&logoColor=white)

</div>

---

## Qué hace

Añade a Claude una herramienta, `show`, que pinta un bloque visual debajo de su respuesta cuando un dato se entiende mejor visto que leído. Claude solo envía los datos: el dibujo lo hace el mod, así que cada gráfico cuesta entre 100 y 400 tokens de salida y a Claude solo le vuelve la palabra «Mostrado.».

### Gráficos

![Gráficos](docs/graficos.png)

### Diagramas

![Diagramas](docs/diagramas.png)

### Iconos (Lucide)

![Iconos](docs/iconos.png)

### En la terminal

```
Login    ████████████████████████████ 100
Pagos    █████████████████████ 75
Informes ███████████ 40

Diseno     ████████                     01/12→10/12
Desarrollo        █████████████████████ 08/12→31/12

 ┌───────┐        ┌─────┐
 │ Front │        │ API │
 └───┬───┘        └──┬──┘
     │  POST /auth   │
     │───────────────▶
     │      JWT      │
     ◀╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌│
```

---

## Instalar en otro equipo

El repositorio es privado: el equipo necesita acceso a él en GitHub y `gh auth login` hecho (o git con credenciales de GitHub).

### Opción A: como plugin (recomendada)

En una sesión de Claude Code en la terminal:

```
/plugin install visual --marketplace diegoperezg7/claude-visual-mod
```

Responde `y` para añadir el marketplace y elige el alcance (usuario, para todos los proyectos). Se actualiza con `/plugin update visual`.

### Opción B: desde una carpeta clonada

```bash
git clone https://github.com/diegoperezg7/claude-visual-mod.git ~/Lab/claude-visual-mod
```

Y en `~/.claude/settings.json`, dentro de `env` (varias rutas se separan con `:`):

```json
"CLAUDE_CODE_PLUGIN_DIRS": "/Users/<usuario>/Lab/claude-visual-mod"
```

Para una sola sesión, sin tocar la configuración: `claude --plugin-dir ~/Lab/claude-visual-mod`.

> Usa una sola de las dos opciones: con las dos el mod se carga dos veces.

### Comprobar

1. Abre una sesión nueva (en VS Code: `Cmd+Shift+P`, «Developer: Reload Window»).
2. `/mcp` debe listar `mcp__visual__show`.
3. Prueba: *«Con la herramienta visual y datos inventados: un donut de tareas, un cronograma de diciembre y un diagrama de secuencia del login.»*

---

## Bloques

| Bloque | Para qué | VS Code / Desktop | Terminal |
|---|---|---|---|
| `kpi` | Cifras clave con variación e icono | Tarjetas | Tarjetas |
| `bars` | Comparar valores, con `tone` de semáforo | SVG | Barras `█` |
| `line` | Evolución de una o varias series | SVG | Sparkline `▁▄█` |
| `gbars` | Barras agrupadas o apiladas | SVG | Valores por grupo |
| `donut` | Reparto de un total | SVG | Barras con % |
| `gantt` | Cronograma con fechas o números | SVG | Barras desplazadas |
| `heatmap` | Matriz de intensidad | SVG | Tramas `░▒▓█` |
| `table` | Tabla; los estados llevan punto de semáforo | Tabla | Tabla o lista |
| `progress` | Avance, coloreado solo | Barra | Barra |
| `compare` | Opción A frente a B | Tarjetas | Tarjetas |
| `flow` | Cajas y flechas con iconos | SVG | Lista por pasos |
| `mermaid` | Secuencia, estados, clases, ER, flowchart, xychart | SVG | Texto con cajas |
| `text` | Markdown | Markdown | Markdown |

**Colores.** Semáforo para estados y avances (verde, ámbar, rojo); azul, naranja, violeta, rosa, pizarra e índigo para series. Cada `kpi`, `compare` y nodo de `flow` puede llevar `icon` con uno de los 48 nombres de la imagen de iconos.

**Ancho.** Los SVG se encogen al ancho del panel; en paneles estrechos el `flow` se dibuja en vertical y las tablas pasan a lista.

---

## Estructura

```
.claude-plugin/
  plugin.json          manifiesto del mod
  marketplace.json     permite instalarlo con /plugin install
hooks/
  hooks.json           módulo que carga Claude Code
  register.tsx         herramienta show, generadores SVG y versión terminal
  icons.ts             48 iconos de Lucide (ISC)
  register.test.tsx    pruebas: claude plugin test .
  vendor/mermaid.js    beautiful-mermaid empaquetado (213 KB)
vendor-src/            adaptador ELK a dagre y receta del empaquetado
docs/                  imágenes de este README
```

## Desarrollo

```bash
claude plugin validate .   # manifiesto, módulo y marketplace
claude plugin test .       # 7 pruebas en terminal y VS Code
```

`hooks/vendor/mermaid.js` se regenera con los pasos de [`vendor-src/BUILD.md`](vendor-src/BUILD.md). ELK no cabe en el límite de 1 MiB por fichero de los mods, así que se sustituye por [dagre](https://github.com/dagrejs/dagre).

## Licencias de terceros

[beautiful-mermaid](https://github.com/lukilabs/beautiful-mermaid) (MIT), [dagre](https://github.com/dagrejs/dagre) y graphlib (MIT), [entities](https://github.com/fb55/entities) (BSD-2-Clause), [Lucide](https://lucide.dev) (ISC). Textos completos en `hooks/vendor/LICENSES.txt` y `hooks/icons.ts`.
