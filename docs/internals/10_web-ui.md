# Web UI

## Primitives

Controls come from [`components/ui`](../../apps/web/src/components/ui), and those exports own
their look. Pick a `variant` or `size`; do not restyle one with `className`. If none fits and the
look is a generic concept, add a variant to the component; a look that belongs to one feature stays
in that feature's own component, not in `components/ui`. Layout classes (width, flex, margin,
position) belong on the parent. `shadcn/no-restyle` fails lint on violations.

Don't style a raw `<button>`, `<input>`, `<select>`, or `<textarea>` to look like a control a
primitive provides. Raw elements are right when the element isn't that control: semantic rows, tabs,
resize handles, swatches, editor surfaces, anything whose behavior or geometry differs by design.

## Styles

Style with Tailwind classes in the component that renders the element.

- Global CSS, in [`index.css`](../../apps/web/src/index.css) or any other stylesheet, is only for
  what classes on the owning component can't express: generated Markdown or imperative DOM, custom
  elements and shadow roots, animations, runtime theme variables and browser
  integration.
- No `style={{ ... }}` or inline `<style>` for static values a class covers. Values computed at
  runtime are fine.
- Theme-only rules use `@variant dark` and `@variant light`, not `.dark` selectors.

## Themes and shared looks

The default theme's colors live in `index.css`. Every other theme is a `ThemeDefinition` whose roles
[`themePalette.ts`](../../apps/web/src/themePalette.ts) writes to `--app-theme-*` variables, which
`index.css` maps onto the same tokens.
[`themePalettes.ts`](../../packages/shared/src/themePalettes.ts) holds a second copy of the default
colors, because the theme editor, the previews and the server need them without a stylesheet, and
`index.html` holds the few the page paints before the stylesheet loads. `themePalette.test.ts` and
`themeBoot.test.ts` fail when a copy drifts.

- `themeDerivedVariables` solves colors from each theme's own surfaces, once for the page and once
  for the sidebar. Attention, success and info are not theme roles, so a theme can't make "waiting for
  you" unreadable or the same color as its accent. Quiet text, status colors and the focus ring are
  roles, and move in lightness only where they would miss WCAG AA. The three levels of text stay apart,
  and the saved theme keeps the value its author wrote. Use `attention` only for what waits for the
  user.
- A block painted in sidebar colors outside the sidebar, such as the settings navigation, carries
  `data-sidebar-palette`, so its text is solved against those colors. A theme's sidebar can be dark
  beside a light page, so a color that differs by appearance there uses `light-dark()`, not `dark:`.
- A theme that names only a few colors gets the rest from its canvas and accent, and what stands on a
  sidebar it names from that sidebar. No derived action color is red, which means failure and deletion.
- A gray accent leaves actions in ink. A colored accent colors them.
- A panel gives or takes its room in one commit, so the conversation is laid out once and its text
  wraps once. [`PanelGlide`](../../apps/web/src/components/chat/PanelGlide.tsx) then moves what the
  panel pushed from where it was to where it now is, by `translate` alone, and does the same when the
  first message sends the composer down from the start screen. Never animate the width or height of
  anything that holds a conversation. A motion turned back midway starts from where things are.
- Popups, menus and selects share `popup-motion`. On a phone, menus and selects open as a sheet
  through `popup-sheet`; `dropdown-glass` and `dialog-glass` own the surface and the shadow.
- Keyboard focus is `focus-ring`: two pixels inside the control's edge, where a scroll container
  can't clip it.
- In a high contrast mode the system replaces every fill and drops shadows. The `forced-colors` rules at
  the end of `index.css` outline whatever carries `aria-current`, `aria-pressed`, `aria-selected` or
  `data-highlighted`, and leave empty elements such as dots and bars their own color. State shown by a
  fill needs one of those attributes. Text on a filled action needs `bg-primary` or
  `forced-color-adjust-none`, or the system puts a box behind it that hides it.
- Toasts keep off the controls of whatever is in front: a dialog, a sheet or the actions over a file,
  which `toastPlacement.ts` finds by `data-surface-subheader`.
- Text is at least 11px (`text-2xs`). Lower emphasis with a text token, not with opacity.
- Chips and links in prose keep the color of the text around them. A chip has its icon and a link
  its underline, so an answer full of either stays readable.

## Composition

The composer surface is the reference.

- [`ComposerSurface.tsx`](../../apps/web/src/components/chat/ComposerSurface.tsx) exports one object
  of small slots: the card, the shelf that stands on it and the strip under it. Slots own their
  classes, take `className`, and spread the rest of their props, merging classes with `cn`. Tone is
  a prop. A slot that needs a control renders `Button`.
- [`ComposerBannerStack.tsx`](../../apps/web/src/components/chat/ComposerBannerStack.tsx) and
  [`YourTurnCard.tsx`](../../apps/web/src/components/chat/YourTurnCard.tsx) compose the shelf. The
  stack owns the order of notices and folds all but the most urgent. The card owns everything that
  waits for the user, approvals and questions alike, so none of it is answered in the timeline.
  In a short window only the text of the open request gives way and scrolls. Its answers, the
  message box and Stop keep their size, so every element between the overlay and that text has to
  be a column that can shrink.
- [`Inbox.tsx`](../../apps/web/src/components/inbox/Inbox.tsx) gathers the same requests from every
  thread and builds them from the card's parts. An answered entry keeps its room while the pointer
  is over the list. It can stand in a window of its own, so popups inside it take their container
  from `PopupContainer` instead of this page's body.

- A part of a page that shows something else once its button was pressed carries
  `data-workspace-focus-place`. [`workspaceFocus.ts`](../../apps/web/src/lib/workspaceFocus.ts) then
  keeps focus there, and waits for the new controls, where it would otherwise go to the first control
  of the area. While the work runs, the button stays and is `aria-disabled`, so it is still there if
  the attempt fails.

Build new UI the same way. Compose or extend a component instead of copying its markup and classes.
When a call site repeats a treatment another one already uses, make it a variant or a slot on the
shared component. A new composer notice is an item of `ComposerBannerStack`.

## Handlers in large components

V8 gives every closure created in one render a single shared scope. A memoized handler keeps
the scope of the render that created it, and that scope holds the other memoized values of that
render. When handlers in one component change at different times, each keeps an older scope that
holds older handlers, and old renders, with their server config and thread data, stay in memory
for as long as the component is mounted. React Compiler's memoized closures do the same.

In large, long-lived components such as `ChatView` and `ChatComposer`, write handlers as plain
functions and wrap them with [`useStableCallback`](../../apps/web/src/hooks/useStableCallback.ts)
only where they leave the component: props, hook dependency arrays, and effect or memo bodies.
Calls inside the component keep the plain function, so work that resumes after an `await` still
acts on the render it started in. A function that a child calls during render, or after an
`await`, comes from a module-level factory memoized on its inputs, so its closure keeps only
those inputs.

## React Compiler

The compiler memoizes a component or hook only when it can prove the code follows React's rules.
Anything it can't prove, such as reading a ref during render or calling `setState` from an effect,
makes it skip the whole function without a build error. Lint reports each skip as a
`react(...)` warning with the note "React Compiler skipped optimizing this component or hook".

Every file under `apps/web/src` must compile. Lint makes those rules errors there, and
`t3code/no-manual-memo` rejects `useMemo` and `useCallback`, which the compiler makes redundant;
no upstream rule bans them outright. It also rejects `"use memo"`. The compiler withholds a cache
scope when a value reaches plain function calls on both sides of a hook call. A `"use memo"`
helper forces one, but hides the ordering problem. Fix the order instead: plain uses of a value go
before the hook, or the helper is inlined. A `use*` helper that calls no hook is compiled as a
plain function and caches nothing, so a derived-value helper reads its source hook itself instead
of taking the value as an argument. `t3code/no-hookless-use-function` rejects a `use*` function
that calls no hook. Lint misses some bailouts, notably `try` with `finally` and
`throw` inside `try`, so [`reactCompilerCoverage.test.ts`](../../apps/web/src/reactCompilerCoverage.test.ts)
compiles every file and fails on any skip. Async handlers rarely need `try`: an
atom command settles into a result, so cleanup can follow the `await`. `useStableCallback` still
marks handlers that leave a large component, as described above.
