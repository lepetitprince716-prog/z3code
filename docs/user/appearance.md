# Appearance and themes

Customize z3code's theme, light/dark appearance, fonts, math rendering, motion, and custom CSS. Appearance settings are saved per device or browser.

## Switch themes and appearance

- Open **Settings → Appearance** to choose a theme and light, dark, or system mode. Select the light or dark preview on a theme card to pair different themes with each mode.
  - Open theme picker from anywhere: `Cmd+Option+A` (macOS) or `Ctrl+Alt+A` (Windows/Linux), or **Change theme** in the command palette.
  - Cycle System / Light / Dark: `Cmd+Option+Shift+A` (macOS) or `Ctrl+Alt+Shift+A` (Windows/Linux), or **Change appearance** in the command palette.

z3code comes with six themes: z3code, Rose, Grove, Ocean, Ember and Iris. Each has a light and a dark version. The colors for "waiting for you", success and information adjust to the theme you choose, so they stay readable on any background.

The same goes for quiet text such as times and descriptions: where a theme's color would be too faint on one of its surfaces, z3code shows it slightly lighter or darker. The saved theme keeps the color you chose.

## Fonts

z3code brings its own fonts, Geist for text and Geist Mono for code, and uses the operating system's font for Chinese. Nothing is downloaded.

- Under **Settings → Appearance → Typography**, choose the **Interface font** and the **Monospace font**, and the size of each.
- Type the name of any font on this device. In Chrome and Edge, **Show installed fonts** asks the browser for permission and then lists them all.
- Turn on **Separate fonts** under **Advanced** to choose the prompt, code and terminal fonts one by one.

## Composer context

Git-backed projects show branch and worktree controls below the composer before the first message. Turn on **Settings → Appearance → Composer context** to keep those controls visible after the thread starts.

## Math

Turn on **Settings → Appearance → Render math** to render LaTeX in agent replies.

- Supports `$…$`, `$$…$$`, `\(…\)`, `\[…\]`, and fenced `math` blocks outside of code.
- Currency like `$5 and $10` stays plain text; use `\$` to escape other literal dollar signs.
- Copying a formula or exporting a table preserves the raw TeX. The composer and sent prompts do not typeset math.

## Motion

The sidebar, the right panel and the terminal drawer slide open and closed. On a phone the settings list and its pages slide too. Adjust **Settings → Appearance → Panel animations** (0–400 ms); at 0 they open immediately, as they do when the operating system asks for reduced motion.

## Custom themes

Choose **Create theme** in **Settings → Appearance** to edit a palette, and **Import theme…** beside it to add a z3code or VS Code theme. A theme made for light or dark is used only for that appearance; the other keeps its theme. A theme you made can be exported as JSON. An imported VS Code theme also colors code with its syntax colors.

### Custom CSS

Open **Custom CSS** in the theme editor for styling beyond palette colors. Custom CSS is saved with the theme and included in exports.

- Use `.dark` or `:root:not(.dark)` to target one appearance.
- Target `data-slot` and other `data-` attributes (such as `[data-chat-header]` or `[data-slot="button"]`) rather than class names, which change between releases.
- External resource loading (`@import`, `image-set()`, and non-`data:`/`#id` `url()`) is blocked for security. Use a [background image](#background-image) for full-size images.
- **Recovery**: If custom CSS hides something you need, press `Cmd+Option+A` / `Ctrl+Alt+A` to switch themes.

## Workstation themes

Workstation themes come from the workstation that serves the web app. Pairing other workstations doesn't change this default.

Select a published theme in **Settings → Appearance** to track server updates, or **Duplicate** it for an independent editable copy.

Manage the server default from the CLI:

```bash
z3code theme set nightfall   # Set default and switch connected/reconnecting clients once
z3code theme clear           # Remove the default without changing current client themes
z3code theme show            # List the default and all published themes
```

### Publish a theme

Save an exported theme JSON into `~/.z3code/userdata/themes/` on the server (or `themes/` under your custom state directory). The filename sets the theme ID (e.g. `nightfall.json` → `z3code theme set nightfall`). Avoid reserved IDs (`system`, `light`, `dark`, or built-in theme IDs).

You can also use a minimal palette format. z3code generates the remaining colors from the canvas and the accent, and the text and rows of the sidebar from `sidebar` if you set it:

```json
{
  "name": "Nightfall",
  "appearance": "dark",
  "canvas": "#1a1b26",
  "accent": "#7aa2f7",
  "colors": {
    "terminalSelection": "#292e42",
    "error": "#f7768e"
  }
}
```

Include an optional `css` string for [custom CSS](#custom-css). Write updates atomically (temp file + rename) so clients never read a partial file.

### Background image

Place a JPEG, PNG, or WebP file (up to 16 MB) next to a published theme file with the same base name (e.g. `nightfall.jpg` beside `nightfall.json`). Reference it in the theme's CSS:

```css
[data-workspace-area="conversation"] {
  background: var(--theme-background-image) center / cover no-repeat;
}
```

Delete the image file to remove it.
