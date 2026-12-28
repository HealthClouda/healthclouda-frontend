# Resolved flags

> Moved here from `CODEBASE_FLAGS.md` once fully resolved. Append only.

---

### FLAG-201 — `Modal` focus handling is nominal, not a real trap ✅ RESOLVED 2026-12-20
**Severity:** P2 · **Area:** Accessibility · **Owner:** @Qeeyat · **Status:** RESOLVED (group 5 PR, @Bastoh)

**Resolution:** every "done when" point, in `Modal.tsx`, which every confirm and form dialog sits on: Tab and
Shift+Tab wrap inside the open dialog; focus goes back to whatever opened it; the page behind does not
scroll while it is open (and the previous value is restored); title and description ids come from
`useId()`. Also: a dialog with a text box puts the cursor in it. Tests in `Modal.test.tsx`, each RED first.
**Found:** 2026-08-13, reviewing PR #69 (DASH-1 overlays)

`src/components/ui/Modal.tsx` focuses the panel once on open, but that's the extent of it:

- Tab walks straight out of the dialog into the page behind it — no containment.
- Focus isn't restored to the trigger element on close.
- No body-scroll lock — the page behind the modal still scrolls.
- `id="modal-title"` (and `modal-description`) are hardcoded, so two `Modal`s open at once would
  duplicate IDs and break `aria-labelledby`/`aria-describedby` for both.

Pre-existing before PR #69, but that PR promotes `Modal` to the shared base every DASH-2…6 confirm
dialog and form modal sits on, which changes the blast radius from "one dashboard" to "five."

**Done when:** Tab/Shift+Tab stay contained inside the open dialog, focus returns to the trigger on
close, body scroll is locked while open, and the title/description IDs are generated per-instance
(e.g. `useId()`).
**Merged:** #239, 2026-12-20.
