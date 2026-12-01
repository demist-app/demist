# TODOs

## Per-office usage page for university disability offices

- **What:** a private page per university offer link showing counts only: students activated, lectures recorded, weekly active, median lecture length. Plus a notice to students that their university sees these anonymous totals.
- **Why:** lets a disability office justify keeping Demist and, later, paying for it.
- **Pros:** the privacy rules live in code instead of a hand-run query.
- **Cons:** a migration (token column), a new page, notice copy on /uni/[code], the claim flow and the privacy policy, and a throwaway-account test.
- **Context:** deferred in the 2026-11-30 eng review (D1) of docs/designs/office-led-first-lecture-plan.md, step 6. Rules already agreed:
  - attribute students through `uni_offer_claims` (never `subscriptions.org_code`)
  - fewer than 5 claimed students: show only "fewer than 5 students so far"; figures from fewer than 5 students are not shown
  - random, revocable, noindex link sent only to the named office contact
  - the student notice must be live BEFORE any counts reach an office, including hand-run reports
  - open from review: earlier claimants (before the notice), and stopping one student showing up when numbers change between views
- **Depends on / blocked by:** the first office whose students have claimed the link and used Demist. Until then, send a hand-run report with the same rules if an office asks.
