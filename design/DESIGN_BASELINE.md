# Design baseline

A reusable visual, motion, and copy standard for products we build (phone-first PWAs and similar tools). It was written after the Desk Buddy redesign (2026-11-27) and is meant to be saved as a skill for later work.

This is a private, serious utility aesthetic: closer to Copilot Money, Robinhood (after the confetti was removed), Linear, and Things 3 than to a marketing landing page or a playful “fintech for kids” app.

---

## 1. Principles

1. **One idea first.** The first screen leads with the thing the person came to see (for a finance tool, the balance). Nothing else competes with it above the fold.
2. **Restraint is the point of view.** Few tokens, one accent, one type family, generous space. Spend boldness in one place; keep everything around it quiet.
3. **Colour is status, not decoration.** Neutrals do the surfaces. The accent is reserved for the thing the person can act on. Green and red are only for money (or other signed magnitude), and always paired with a + or − sign (or U+2212).
4. **Rows, not tiles.** Activity and records read faster as typographic rows with hairline rules than as a grid of identical rounded cards.
5. **Structure encodes information.** Borders, dividers, and badges exist to mark a control, a group, or a state — not to dress the page.
6. **Motion answers actions.** One orchestrated entrance is enough. No ambient motion, no staggered fade-up on every row, no celebration on wins or losses.
7. **Copy is a design material.** Short, specific, human, sentence case. Name things the way the person understands them, not the way the system is built.
8. **It has to work as a tool.** iPhone-first, 44px taps, WCAG AA contrast, `prefers-reduced-motion` respected, keyboard focus visible, loading / empty / error / offline / locked states designed — not left blank.

### Hard avoids (AI-slop tells)

- Generic default fonts as the hero face (Inter, Roboto, Arial, naked `system-ui`).
- Glows, neon, decorative blur, glassmorphism.
- Purple or pink gradient washes; warm cream + terracotta “AI default”; acid green on near-black as a reflex.
- Emoji clutter, mascots, per-item candy colours, confetti.
- Tracked-out ALL-CAPS eyebrows, a single accented word in every headline, `01 / 02 / 03` markers unless the content is really a sequence, trailing `→` on every button.
- Identical soft-shadow SaaS cards on everything.
- Fade-and-slide-up on every section or card.

---

## 2. Type

**One family, or two if the second has a job the first cannot do.** Prefer a good variable font with a real italic or width axis, vendored and preloaded, `font-display: swap`, metric-compatible fallbacks (`-apple-system`, `"Segoe UI"`, `system-ui`).

Desk Buddy uses **Mona Sans** (GitHub, SIL OFL), one 98 KB woff2, weight 200–900 and width 75–125. Roles are made with weight and width, not extra families:

| Role | Size | Weight | Width | Notes |
|---|---|---|---|---|
| Hero number (balance) | ~40–48px | 640 | 118% | Tabular figures; cents at half size |
| Page title | ~28–32px | 700 | 112% | Sentence case |
| Section head | ~17–20px | 650 | 106% | |
| Body | 17px (1.0625rem), floor 16px | 430 | 100% | Measure 45–75ch |
| Meta / captions | 13–15px | 430–560 | 100% | Secondary ink |

- Money, counters, and timestamps use `font-variant-numeric: tabular-nums` so digits don’t jitter during count-ups.
- Use a real minus (U+2212) in money strings.
- Line length under 80 characters; line-height tuned to the face, not a universal ratio.
- Load only the weights you use. Zoom, Dynamic Type, and user font scaling must keep working.
- Sentence case everywhere. No all-caps labels.

---

## 3. Colour and spacing tokens

Name roles, not a bag of swatches. Light and dark share roles; dark is composed, not inverted.

Desk Buddy tokens:

| Token | Light | Dark | Role |
|---|---|---|---|
| Canvas | `#F3F4F6` | `#0B0D10` | Page, top bar, tab bar |
| Surface | `#FFFFFF` | `#15181D` | Only things you operate (switch panel, inputs, sheets) |
| Sunk | `#E9EBEF` | `#1C2026` | Well / track of a switch |
| Ink | `#0D1117` | `#EEF0F3` | Primary text and the chart line |
| Ink-2 | `#565D68` | `#A2A9B4` | Secondary text |
| Ink-3 | `#646B76` | `#8A919C` | Tertiary, inactive tabs |
| Rule | `#DADDE3` | `#272B32` | Hairline separators |
| Signal (the one accent) | `#1A56DB` | `#6AA5FF` | Switch on, primary buttons, focus ring — nowhere else |
| On-signal | `#FFFFFF` | `#07101F` | Text/icon on the accent |
| Gain / Loss | `#0A7A4A` / `#BF2F3B` | `#3FCB88` / `#FF6F72` | Money direction only, with +/−. Pale washes for chart area fill |
| Live | `#F2A900` | `#FFC233` | “Real money” badge (and an optional amber rule). Never reused, so it can’t be mistaken for Paper |

**Contrast floor (WCAG AA):** body text 4.5:1, large text and icons/controls 3:1. Check both themes, overlays, and disabled states. Do not rely on colour alone.

**Spacing:** a tight scale (4/8/12/16/20/24/28/32). iPhone-first 390×844, max width ~560px, safe-area insets on the top bar and tab bar. Tap targets 44×44px. Corner radii: panels ~16px, controls ~12px — one or two radii, used consistently. No soft grey shadow under every card; if a shadow exists, it is only on a moving thumb or a sheet.

**Theme:** follow `prefers-color-scheme`. Set `theme-color` and `color-scheme` for both.

---

## 4. Layout patterns

- **Hero:** a short label (e.g. a Paper / Live badge plus “Demo account”) and one dominant figure. Supporting signed figures sit directly under it. No gradient card behind the number.
- **Chart:** treated as an instrument. Start/baseline line visible, area fill only for gain or loss against that line, end dates, current-point mark, scrub-to-read. Empty state is a quiet dashed box, not an illustration.
- **The primary control** is the only bordered surface above the fold when it is the only action (Desk Buddy: the new-trades switch). The whole labelled row is the tap target; the visual toggle remains the accessible `role="switch"`.
- **Ledgers and feeds:** key-value or activity rows, hairline rules, day headers in plain language (“Today”, “Yesterday”, then a weekday + date). Monochrome SVG glyphs, not emoji.
- **Navigation:** a fixed bottom tab bar on a phone. Mark the current tab with type weight/colour and one quiet indicator (a hairline), not a filled pill or a glow. See navbar.gallery (minimal / finance).
- **Sheets:** title, description, actions, from the bottom on a phone (shadcn Sheet anatomy). Confirmations are cancellable. Errors sit under the actions and say how to fix the problem.
- **Loading:** skeleton blocks shaped like the content they replace, slow opacity pulse, no shimmer (shadcn Skeleton). Cross-fade into the real view. Static under reduced motion.
- **Lock / empty / offline:** designed screens, not a blank main. A lock screen is calm and brief.

Always leave enough `padding-bottom` that the last row clears the tab bar. This was a residual defect in the 2026-11-27 Desk Buddy polish (Home, Bots, and Learn last rows sit under the tab indicator at 390×844). Fix: raise body/main padding-bottom so it exceeds tab bar height + indicator + safe area + one row’s padding (aim ~110px + safe-area, then verify in a screenshot).

---

## 5. Motion rules

Use GSAP (timelines for sequences) or Motion. Animate **transform and opacity only**.

- **One entrance** on first reveal (unlock or first Home): number count-up, then the chart line, maybe the signed figures in the same timeline. Not a fade-up on every card.
- **Count-ups:** animate a dummy value, write with a currency formatter and tabular figures. If `prefers-reduced-motion: reduce`, set the final value immediately (`gsap.matchMedia` or `duration: 0`).
- **Action-driven:** tab changes (cross-fade or a short shared-axis / sliding hairline, ~300–420ms, `power2.out` / `power3.out`), filter changes (one short out/in of the list, not a per-row stagger), spring-like presses on the switch, filters, and primary buttons (short scale, adult overshoot — not a toy bounce). Sheets rise from the bottom.
- **Cleanup:** kill tweens when leaving a view. `will-change` only on elements actually animating.
- **Reduced motion:** no pulse, no count-up, no spring; instant state changes.

Do not: staggered list entrances, looping decorative motion, confetti, glow pulses, layout animation of `top`/`height` when a transform will do.

The MotionSites idea (“cinematic instead of generic AI motion”) is applied as *intention and orchestration*, not as a fashion-hero reel, in a utility app.

---

## 6. Copy rules

- Sentence case. Active voice. One job per string.
- Short and specific. Cut filler. Proper English, just terse.
- Names the person would use: “Breakout test”, “V1”, “Paper”, not system ids as the headline (ids can be a subtitle).
- Buttons say what happens: “Unlock”, “Save key”, “Pause new trades”, “Lock Desk Buddy”.
- Errors say what went wrong and how to fix it. They don’t apologise and they aren’t cute.
- Empty states invite a next step.
- Ban Humanizer tells: “It’s not just X, it’s Y”; “Let that sink in”; “At its core”; “Here’s the thing”; “Honestly?”; “I’m not saying X, but…”.
- Ban marketing hype, stacked emoji, and re-explaining what’s already on the screen.

---

## 7. Icons, assets, implementation

- Monochrome inline SVG, 1.8–2.2px strokes, used sparingly. No emoji in the chrome.
- Vendor fonts and animation libraries under the app (`fonts/`, `vendor/`) so a PWA still works offline after the first load. Preload the face. Hash vendor files into the service-worker cache name.
- PWA: manifest, Apple touch icons, standalone, safe areas, `theme-color` per scheme.
- If the product shows money or account state, a **Paper vs Live** badge must be unmistakable. Live gets the reserved Live colour; Paper stays outlined and quiet.

---

## 8. Checklist (run before shipping a UI)

**Look**
- [ ] No generic hero font, glow, glass, or purple/pink gradient
- [ ] One accent, used only for actions / focus
- [ ] Hero is the main fact, not a decorated card
- [ ] Rows/ledgers rather than a sticker-book of cards
- [ ] Light and dark both designed and contrast-checked
- [ ] Last content clears the tab bar and any fixed chrome (screenshot at 390×844)

**Motion**
- [ ] One entrance, then action-driven motion only
- [ ] Transform/opacity only; tweens cleaned up
- [ ] `prefers-reduced-motion` skips motion

**Copy and UX**
- [ ] Short human sentence-case copy; no AI tells
- [ ] Loading, empty, error, offline, locked, and disabled states exist
- [ ] 44px taps, visible `:focus-visible`, cancellable confirms
- [ ] Colour is not the only code for meaning

**Verify**
- [ ] iPhone 390×844 screenshots of every tab, lock, settings, and dark Home
- [ ] No console errors; no plaintext secrets in the shipped static files

---

## 9. Sources

**Products studied (Desk Buddy research):** WHEALTH, Robinhood (incl. confetti removal, 2024 identity, charts), Copilot Money, Revolut 7, Linear design resets, Things 3, Apple Design Award work in the category (Flighty, Gentler Streak). Notes: `app/DESIGN_RESEARCH.md` in eyubjj/forex-desk.

**Skills and libraries:** Anthropic frontend-design; Impeccable (typeset, colour, polish, critique); GSAP core/timeline/performance; Motion (vanilla `motion` package); UI UX Pro Max (https://ui-ux-pro-max-skill.nextlevelbuilder.io, uupm.cc); Humanizer (blader/humanizer); caveman (terse, not broken English).

**Component and reference galleries (from Elvis’s 2026-11 videos):**
- 21st.dev — components and design references
- ui.shadcn.com — Skeleton, Switch, Sheet, and similar patterns (reimplement in the app’s stack)
- MotionSites — cinematic, intentional motion instead of generic AI staggers
- land-book.com, supahero.io, navbar.gallery — composition, hero restraint, navigation
- (Other galleries in the same list — pricing pages, emails, ads, OG images — only when the product actually needs them)

---

## 10. Desk Buddy snapshot (2026-11-27)

- **Repo:** `app/` in eyubjj/forex-desk. Research: `app/DESIGN_RESEARCH.md`.
- **Commits:** `9a0413a` first redesign; `969893c` (and related docs commits) polish pass.
- **Live PWA:** https://eyubjj.github.io/desk-buddy/ (public repo, data encrypted, lock screen first).
- **Look:** Mona Sans, fog canvas, one true-blue accent, Paper badge, typographic ledger, scrubbable equity chart, shadcn-like skeletons and sheets, GSAP entrance and tab indicator.
- **Tab bar overlap:** fixed in QA pass e48d5e6 (2026-11-27).

## Detail and motion rules (@charles.unemployed, added 2026-11-27)
Apply gradually, one small item per Claude run. Full text:

# UI rules from @charles.unemployed (Elvis, t159u)

## Design rules (https://www.tiktok.com/t/ZPN5Mr1AE/)

Give this to your AI agent: Follow these design rules in every UI you build: - Nested rounded corners: make the inner radius the outer radius minus the padding - Borders: use alpha colours like rgb(0 0 0 / 0.12) instead of solid hex, so they blend into any background - Palettes: build them in OKLCH instead of HSL, so equal lightness actually looks equal - Gradients: add "in oklch", like linear-gradient(90deg in oklch, blue, orange), so they don't go grey in the middle - Icons: match the icon's stroke width to the weight of the text next to it - Carousels: fade the edges with mask: linear-gradient(90deg, transparent, black 15% 85%, transparent) - Icon swaps: blur the outgoing icon as it fades out (filter: blur(4px)) - Dark mode: show depth with lighter surfaces, because shadows barely show up - Full-height sections: use 100dvh instead of 100vh, which breaks in Safari - Product shots on a white background: mix-blend-mode: multiply, so the white disappears

## Animation rules (https://www.tiktok.com/t/ZPN56wqsK/)

Give this to your AI agent: Follow these animation rules in every UI you build: - Entrances: start from scale 0.97 with opacity 0, never from scale 0 - Buttons: scale to 0.97 while pressed, with button:active { scale: 0.97 } and transition: scale 150ms ease-out - Wrong passwords: shake the field (translateX 0, -10, 10, -6, 6, -3, 0px over 360ms) as well as turning it red - Steppers: slide the next step in from the direction you're going instead of crossfading - Accordions: :root { interpolate-size: allow-keywords }, so height: auto animates smoothly - Moving things: animate transform, never top or left, so the browser doesn't repaint every frame - Theme switches: turn transitions off while the theme changes, with .theme-switching * { transition: none !important } - Tooltips: delay only the first one; once one is open, show the rest instantly - Flicks and drags: on release, hand off to a spring that keeps the release velocity, like animate(y, 0, { type: "spring", duration: 0.5, bounce: 0, velocity }), instead of a fixed-duration transition - Carousels: past either end, add resistance that grows the further you pull, then spring back
