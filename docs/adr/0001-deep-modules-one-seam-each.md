# ADR-0001: Deep modules, one seam each (v5)

Status: accepted, 2026-12-14.

Context: v2–v4 grew lib/model.ts into an 846-line module holding lanes,
numerics, two fits, evidence, farm economics and board assembly behind one
file. Understanding any one concept meant reading all of it; the interface
main.ts crossed was the whole file's export list.

Decision: split along the domain seams the glossary already names —
snapshot, lanes, numerics, value-model, odds-model, evidence, farm, board —
each deep behind a small interface, with lib/model.ts as the facade main.ts
crosses. No behaviour change: board.json, dashboard and dossier are
byte-identical to v4 (verified by diff), so the refactor is judged on
locality and leverage, not on new numbers.

Consequences: a change to farm wording touches farm.ts only; a change to a
fit touches its model module and the evidence that measures it. Tests cross
the same seams callers do (test/radar.test.ts).
