# Class register

Primary target: web/features/classroom/register/ClassRegister.tsx
Related targets: web/features/attendance/StudentRow.tsx, web/features/classroom/Workbench.tsx

## Direction contract

Purpose: Teachers record attendance and activity grades from a familiar class ledger. Operate mode; classroom use on a phone or laptop in ordinary daylight.

Authority: docs/class-register-design.md is the accepted interaction brief. DESIGN.md, Vazir and the existing purple palette remain authoritative.

Composition: Compact course context, two persistent modes, one toolbar and a ledger with a pinned name column and date headers. Mobile offers a single selected column and an explicit ledger switch.

Interaction: Direct attendance buttons; numeric grades with next/previous keyboard navigation. Notes remain available without leaving the register. A persistent save bar reports exact unsaved counts.

Integrity: Frozen historical audiences, revisions and submission versions remain authoritative. Grade batches commit atomically; attendance retains per-session receipts and clear partial progress. Publication is explicit and separate.

Proof: Test persisted writes, retry receipts, rollback, access denial, mobile overflow, keyboard entry and dirty-state protection. No deployment. Advanced spreadsheet import and offline recovery are deferred until the core workflow is verified.
