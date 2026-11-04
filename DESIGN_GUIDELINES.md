# Elbaraka Design Language: Quiet Precision (Tesla-inspired)

Quiet Precision is a Tesla-inspired language for Elbaraka's operations and ordering tools: a solid white canvas, solid surfaces with no transparency, flat sections instead of cards, light type, and one electric-blue gradient for the main action. Use the existing components and tokens as the source of truth.

## 1. Product and experience

The product serves managers, purchasing staff, delivery staff, and customer stores. Design for frequent decisions, clear stock and document status, and reliable use on phones and warehouse tablets.

| Mode | Use | Character |
| --- | --- | --- |
| Calm operations | Staff workspace, lists, forms, dashboards | Quiet surfaces, crisp hierarchy, compact information, restrained feedback |
| Calm storefront | Customer catalog, order review, account history | Product-first, approachable, clear prices and quantities |
| Focused stage | Sign-in, account verification, a future one-time setup flow | White page, one centred task, no competing decoration |

Default to calm. Use a focused stage only when a person is completing a short, linear task. Do not add a cinematic treatment to daily operations, and do not add 3D to this ERP.

Principles:
- Make the next action and current status easy to find.
- Preserve context when moving between a list, a record, and its actions.
- Prefer tables for comparison on desktop; use the existing labelled stacked rows on narrow screens.
- Keep preview data unmistakably separate from authenticated live data.
- Make common actions comfortable on touch screens and fully operable by keyboard.
- Use Moroccan business context in labels, MAD currency, product quantities, and English/Arabic layout; do not decorate with generic marketplace imagery.

## 2. Source of truth and tokens

The source of truth is [src/app/globals.css](src/app/globals.css), with Tailwind 4 theme mappings and CSS variables. Reuse shared primitives in [src/components/ui](src/components/ui). Do not create a second theme file or add one-off global selectors for component styling.

### Colour

| Token | Light | Dark | Meaning |
| --- | --- | --- | --- |
| `--background` | `#ffffff` | `#0b1020` | Solid page canvas |
| `--foreground` | `#101a33` | `#eef2ff` | Primary text |
| `--card` | `#f4f6fc` | `#141b33` | Solid panel fill for the storefront and overlays; flattened to transparent inside staff pages |
| `--surface` | `#f6f8fd` | `#10172b` | Sidebar and bottom bar |
| `--popover` | `#ffffff` | `#182140` | Dialogs, menus, map overlays |
| `--muted` / `--secondary` | `#edf1fa` / `#e5ecfc` | `#1a2342` / `#222d54` | Hover, selected and secondary-button fills |
| `--primary` + `--gradient-brand` | `#3e6ae1`, gradient `#6a95ff` to `#2a4ec2` | `#5b86f5` | Main action (buttons, default badges); solid `--primary` for indicators |
| `--hero` + `--gradient-hero` | deep blue gradient | deeper navy gradient | Hero bands |
| `--saffron` | `#d99100` | `#f0b43c` | Attention and pending |
| `--destructive` | `#cf2f2b` | `#f0716d` | Errors and irreversible actions |

Use semantic utilities such as `bg-card`, `text-subtle`, `border-divider` and `text-primary`. Status colours stay meaningful: green for available or paid, amber for pending, red for blocked or error. Avoid raw colours outside the token definitions.

### Type

- Interface: Albert Sans, with Tajawal for Arabic glyphs, both loaded in [src/app/layout.tsx](src/app/layout.tsx). Figures use tabular numerals.
- Weights are capped by the theme (`semibold` and `bold` render at 500) so headings stay light.
- Page titles: 28px on phones, 44px on desktop, weight 500, tight tracking (`.workspace-page-title`).
- Body copy: 14px; secondary text uses `text-subtle`.
- No all-caps labels. The only capitals are the ELBARAKA wordmark.

### Shape, space, and depth

- Corners are 4px (`rounded-lg`); dialogs and overlays 6px; badges 2px. Avatars and map pins stay round.
- Every surface is solid; nothing is see-through. Only the hero and primary buttons use gradients.
- Avoid cards. Inside staff pages `globals.css` flattens anything using the `bg-card` fill (no panel, border, shadow or side padding), so content sits on the page and is grouped by headings, whitespace, tables and hairline dividers. Add `item-rule` to repeated entries (products, clients, roles) to separate them with a hairline. Panels remain only where they carry meaning: dialogs, menus, the map, and the customer storefront.
- Navigation chrome uses `.nav-surface` (solid `--surface`); floating layers use `shadow-popover`.
- Buttons and inputs have a 40px minimum touch target (44px for inputs on phones); primary actions may be 48px.
- Motion is limited to responses to a person's action (dialogs, sheets).

### Navigation

- Desktop: a flat sidebar (collapsible) with thin icons; the current page is a soft grey fill.
- Phones: a slim top bar (wordmark, language) and a bottom tab bar with the four pages each role uses most plus "More", which opens a sheet with every page, language, theme and sign-out.

## 3. Shared components and behavior

| Need | Reuse |
| --- | --- |
| Buttons, inputs, labels, selects, badges | `src/components/ui` |
| Tables and mobile stacked rows | `src/components/ui/table.tsx` and `.table-stack` in `globals.css` |
| Dialogs and phone bottom sheets | `src/components/ui/dialog.tsx` |
| Staff shell and page header | `src/components/admin/AdminWorkspace.tsx` |
| Desktop sidebar | `src/components/admin/StaffSidebar.tsx` |
| Phone bottom bar and More sheet | `src/components/admin/MobileNav.tsx` |
| Branded sign-in and account setup frame | `src/components/auth/AuthFrame.tsx` |
| Customer ordering | `src/components/customer/CustomerOrderPortal.tsx` |
| Theme switch | `src/components/theme/ThemeToggle.tsx` |

Use icon buttons only for familiar, unambiguous actions; add an accessible name and tooltip where needed. Never nest interactive controls. Use `aria-current="page"` for navigation, `aria-pressed` for toggles, and live regions for loading, errors, and result changes.

## 4. Operational information design

- Keep role-specific navigation and action visibility consistent with the server-side role policy. The interface is not an authorization boundary.
- Place the page title and a short task-focused description before the main work surface.
- Show lifecycle state close to its order, receipt, production batch, invoice, or return.
- Keep stock quantities with their unit (`g` or `each`) and format monetary values in MAD.
- Use stable document identifiers and tabular numerals for quick scanning.
- Tables may scroll horizontally when columns cannot be usefully stacked. At phone widths, preserve column names through the `.table-stack` labels.
- Every empty state should explain the missing content and expose a relevant recovery action when one exists.
- Forms should group related fields, identify required values, retain entered data on validation errors, and keep the primary action easy to reach.

## 5. Preview, live data, and privacy

- The staff preview stores synthetic operational data in browser storage. Label it clearly and never present it as a live database record.
- Authenticated workspace pages use server-side identity, role, workspace checks, and database policies. Do not rely on hidden navigation or client-side state for access control.
- Never put server secrets, private customer data, or sensitive account fields in public client data or browser storage.
- Customer-visible catalog and order details must come from the approved customer-facing data paths. Do not expose internal stock, supplier, or staff-only fields.
- Avoid changing transaction behavior as part of a visual refactor unless the change is separately reviewed and tested.

## 6. Motion and focused stages

- Keep motion short and responsive to a user action: opening a dialog, choosing a tab, saving, or confirming.
- Do not animate repeated lists on scroll, parallax the workspace, tilt operational cards, or add ambient animation to dashboards.
- Respect `prefers-reduced-motion`; the global reduced-motion rule is in `globals.css`.
- Use the dark focused-stage treatment for sign-in and future short, linear account setup only. Keep the form readable and mobile-first; do not add 3D or WebGL dependencies.

## 7. Responsive and accessibility checks

- Verify important flows at 360px, 768px, and 1280px in light and dark themes.
- Test Arabic with `dir="rtl"`; use logical spacing (`start`, `end`, `ps`, `pe`) for new layout code.
- Check keyboard focus, touch targets, text wrapping, status contrast, and dialogs with a screen reader-friendly title.
- Keep safe-area insets for fixed phone navigation and actions.
- Ensure status is not communicated by color alone.

## 8. Verification

- Run `npm run lint` and `npm run build` for UI changes.
- There is no `npm test` or `npm run typecheck` script in `package.json` currently. Add focused tests when introducing new pure business or formatting logic; visual-only work should not add speculative test infrastructure.
- Review the changed flows at phone and desktop sizes and confirm that preview/live labels, Arabic direction, dark mode, and reduced motion remain usable.
