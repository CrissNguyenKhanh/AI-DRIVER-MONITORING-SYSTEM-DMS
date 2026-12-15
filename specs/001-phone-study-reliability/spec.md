# Phone + Gaze study reliability

## P0 — Record why collection ended
A participant who changes camera/session/mode or reaches a recording limit can stop and export. The recorded reason survives React effect cleanup and repeated stops. Clearing RAM still removes the export.

## P0 — Measure false warnings against comparable exposure
An evaluator reports the count of sampled false-warning runs alongside negative exposure. The hourly metric includes only runs observed on the same continuous labelled negative intervals used for exposure. Adjacent sample indices, a gap at most 1,500 ms and the same recording and label interval are required. Report the number of runs eligible for the rate separately, including when the rate is unavailable.

## Acceptance
- Context, mode, and limit stop reasons survive cleanup. Manual Stop still exports USER_STOP.
- An isolated false warning remains visible in the raw count but contributes no unobserved exposure or rate event. A label boundary resets run continuity.
- Group isolation and consent requirements remain in effect. Live target stays UNKNOWN without evaluated target evidence.
