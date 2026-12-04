# AssessLy Design System

This guide defines the visual language and interaction rules for AssessLy and for new screens that should feel native to the product.

## Product character

AssessLy is a focused assessment workspace: dark, calm, structured, and practical. The interface should feel reliable during a quiz, live session, or analytics workflow. Use warm orange for action and orientation, neutral surfaces for hierarchy, and green/red only for semantic feedback.

Avoid visual noise, decorative gradients, excessive shadows, dense borders, and animated layout movement. Prefer clear hierarchy, stable dimensions, and short feedback transitions.

## Anti-AI-slop quality bar

New work must look intentionally designed for AssessLy, not like an automatically generated dashboard template. The UI should feel editorial, restrained, and useful.

- Do not use generic AI aesthetics: purple/blue neon gradients, glowing blobs, glassmorphism everywhere, rainbow accents, robot faces, brains, magic wands, or decorative sparkle clusters.
- Do not add emoji, ASCII arrows, excessive exclamation marks, filler copy, or vague labels such as `Supercharge`, `Unlock`, `Magic`, or `Powered by AI`.
- AI features must use the existing AssessLy orange accent and the same card, border, typography, and spacing system as the rest of the product. AI functionality should be communicated by a clear label and a standard icon, not by a special “AI theme”.
- Prefer MUI Icons (`@mui/icons-material`) for new icon work, with consistent size and stroke/weight. Do not introduce a new icon library for one screen or replace a standard action with a decorative symbol.
- Icons must have a real semantic purpose. If removing the icon would not reduce ambiguity, omit it.
- Avoid flat, undifferentiated layouts where every section looks like the same card. Use spacing, typography, alignment, and restrained borders to create hierarchy.
- Avoid gratuitous rounded pills, oversized hero text, huge empty gradients, and one-off dashboard widgets.
- Copy must be specific to the user’s task. A button should say what it does, and an error should say how to recover.
- Every new component must remain polished at mobile, tablet, and desktop widths; visual polish is not a desktop-only effect.

## Color tokens

Use semantic tokens instead of one-off colors. The source of truth is `frontend/src/index.css`.

### Dark mode

| Token | Role | Current value |
| --- | --- | --- |
| `background` | App/page background | `oklch(0.115 0 0)` |
| `card` | Cards and elevated panels | `oklch(0.155 0 0)` |
| `foreground` | Primary text | `oklch(0.96 0 0)` |
| `muted-foreground` | Supporting text | `oklch(0.62 0 0)` |
| `border` | Dividers and control outlines | `oklch(0.245 0 0)` |
| `input` | Form control background | `oklch(0.175 0 0)` |
| `primary` | AssessLy orange; primary actions | `oklch(0.65 0.145 48)` |
| `secondary` | Secondary controls | `oklch(0.205 0 0)` |
| `success` | Correct, accepted, connected | `oklch(0.62 0.14 156)` |
| `destructive` | Errors, delete, decline | `oklch(0.58 0.20 25)` |

### Light mode

Light mode keeps the same semantic roles: crisp white cards, pale neutral surfaces, near-black text, muted orange primary, and the same green/red feedback semantics. Do not introduce a separate brand palette for light mode.

### Color rules

- Orange means action, selection, progress, or brand—not generic decoration.
- Green means correct, successful, accepted, or online.
- Red means destructive, incorrect, disconnected, or blocked.
- Yellow/amber is reserved for warnings, waiting rooms, anti-cheat notices, and attention states.
- Never communicate state by color alone; include text, an icon, or both.
- Use `bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`, `text-primary`, `text-success`, and `text-destructive` rather than arbitrary values.

## Typography

- Body/UI text: `Inter`, system fallback.
- Headings and display labels: `Plus Jakarta Sans`.
- Codes, IDs, and technical labels: `JetBrains Mono` via `font-mono-label`.
- Body base: approximately 14.5px with a 1.55 line height.
- Headings use tight tracking and compact line height.
- Use sentence case for normal UI text. Use uppercase only for short eyebrow labels such as `LIVE SESSION`, `ANALYTICS`, or `QUESTION 2`.
- Keep labels concise. Prefer `Save question`, `Start session`, and `View results`.

## Layout and spacing

- Use a centered content column with generous horizontal padding on desktop and 16px minimum padding on mobile.
- Use the existing Tailwind spacing scale; avoid arbitrary values unless they solve a measured layout issue.
- Group related content in cards or bordered sections. Separate sections with spacing, not extra decorative lines.
- Keep repeated controls aligned to a common edge. Bulk actions and row actions should use the same height, visual weight, and predictable gap.
- Reserve space for async states so loading text, errors, and results do not move surrounding content.
- New questions, toasts, and panels must not cause scroll anchoring or unexpected page jumps. Use stable containers and `overflow-anchor: none` where appropriate.

## Surfaces and cards

- Default card: `bg-card`, `border-border`, rounded-lg.
- Elevated surface: use `surface-elevated` sparingly.
- Hoverable card: use `card-lift`; movement should be subtle and never change document flow.
- AI or insight panels: use a primary-tinted border/background, not a new color family.
- Avoid nesting more than two prominent bordered surfaces unless the content genuinely needs hierarchy.

## Controls

### Buttons

- Primary action: orange filled button with readable dark/white foreground as provided by the token.
- Secondary action: outline or neutral surface.
- Destructive action: red only for delete, terminate, decline, or irreversible actions.
- Match button heights within a control group. Use consistent horizontal padding and a visible gap between adjacent buttons.
- Every disabled control must still communicate why it is disabled through nearby helper text, an inline status, or a CSS-based interaction pattern. Do not rely on browser title tooltips.
- Use standardized icons from `lucide-react` instead of text arrows such as `->` or `=>`.

### Inputs

- Use the shared Input, Label, Select, and Button components.
- Keep labels above controls and helper text below them.
- Invalid fields use a destructive border/ring and a direct reason, for example: `Enter a valid number.`
- Numeric inputs must reject invalid characters and explain the accepted format.
- Preserve control height and position while validation text appears; reserve or animate the message area instead of pushing the whole form unexpectedly.

### Icons

- Icons explain or reinforce a label; they do not replace important text.
- Keep icon sizes consistent: 14–16px for inline controls, 18–20px for prominent actions.
- Center icons with `inline-flex items-center justify-center`.

## Feedback and states

Every async or editable feature should have explicit states:

- Idle: neutral control.
- Loading: stable control dimensions with a small spinner; disable duplicate submissions.
- Success: concise success toast or inline confirmation.
- Error: actionable message near the affected control; highlight the affected section.
- Unsaved: amber border/badge or equivalent subtle indication.
- Saved: success/neutral saved badge.
- Locked: disabled fields plus a visible explanation; keep allowed actions such as delete or publish controls separate.

Toasts should be responsive, width-constrained, stacked, and removed one at a time. Never allow a toast to cover a primary mobile action. Do not show duplicate messages for one user action.

## Motion

Motion should feel quick and calm:

- Use opacity, color, and small transforms; avoid layout-affecting movement.
- Typical transition duration: 150–250ms.
- Expand/collapse the entire clickable region, not only an icon.
- Keep content height stable while async data changes where possible.
- Respect `prefers-reduced-motion`.
- Avoid repeated polling animations or flickering labels. Prefer a stable loading state with a spinner.

## Responsive behavior

- Design from the narrow viewport upward.
- Controls wrap cleanly; action groups may become full-width vertical stacks on mobile.
- Toasts use `max-width: min(calc(100vw - 2rem), 420px)` and safe-area spacing.
- Tables, analytics cards, and live-session controls must remain usable without horizontal clipping.
- Keep touch targets at least 40–44px high where practical.
- Do not depend on hover for meaning or access.

## Live quiz and assessment UX

- Make connection state visible: connecting, connected, waiting, ended, and disconnected.
- Never silently move a student between join, waiting-room, quiz, and results states.
- Confirm destructive navigation away from an active attempt with a custom UI modal, not a browser `alert` or `confirm`.
- Preserve progress and show whether an unfinished attempt was submitted or resumed.
- For teachers, show participant state and live answer statistics in a visually prominent, clearly labeled area.

## Content and language

- Use plain, direct language.
- Avoid AI-looking filler, unexplained jargon, and excessive punctuation.
- Use a normal hyphen `-` where a hyphen is needed; do not use decorative long-dash patterns.
- Do not use raw arrow characters for navigation; use a standard icon plus a label.
- Error messages should say what happened and what the user can do next.

## Implementation checklist

Before shipping a new screen or component, verify:

- It uses semantic theme tokens rather than hardcoded colors.
- Dark and light modes both have readable contrast.
- Loading, success, error, disabled, locked, and unsaved states are designed.
- Async changes do not move neighboring controls unexpectedly.
- Actions are keyboard accessible and have visible focus states.
- Destructive actions use a custom confirmation modal.
- Mobile layout has no clipped controls or overlapping toasts.
- Icons are standardized and vertically centered.
- The component feels consistent with the existing AssessLy cards, orange primary actions, neutral surfaces, and restrained motion.
