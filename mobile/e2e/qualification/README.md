# Candidate 8 recovery-record qualification (10 Dec)

`candidate8-recovery-repro.test.ts.txt` reproduces, on the EXACT candidate 8 code, what happens when a recovery record is
damaged after a reservation committed and its answer was lost. Its assertions describe candidate 8's behaviour (they
pass on `56c55b2f` and fail on this successor). It is stored as .txt (not compiled or run here: its imports are relative to `__tests__`). To run it
against candidate 8:

    git worktree add /tmp/c8 56c55b2fbfa8007bd9c7d45f1529719ed7c2ea26
    cp mobile/e2e/qualification/candidate8-recovery-repro.test.ts.txt /tmp/c8/mobile/__tests__/candidate8-recovery-repro.test.ts
    cd /tmp/c8/mobile && npx jest __tests__/candidate8-recovery-repro.test.ts --forceExit     # 12 passed

The same scenarios with the fixed expectations are `mobile/__tests__/recoveryFailClosed.test.ts`.
