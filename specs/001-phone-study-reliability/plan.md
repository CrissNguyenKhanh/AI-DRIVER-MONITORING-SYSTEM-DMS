# Implementation plan

Baseline main f2feb8c includes V6.4 collection, grouped evaluation and V7 cockpit. Use the existing scalar recorder and evaluator. Follow AGENTS.md for scope and validation.

1. Reproduce the recorder stop reason being overwritten by effect cleanup, and align sampled false-run rate with measured negative exposure.
2. Make recording stop idempotent, retain clear behavior, and keep recorder CSV/JSON contracts. Add a rate-eligible run count while keeping the raw count.
3. Run focused regressions, available full tests, mocked browser smoke, and CPU inference on available pinned models. Record local startup/DB/model limits and preserve the Windows results as historical.
