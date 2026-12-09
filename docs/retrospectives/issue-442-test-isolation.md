# Isolate concurrent DID API tests

This delivery covers test ownership and duplicate local verification from #442.
The cleanup hook previously stopped containers by name and project prefix from
every runner lane. The test fixture already owned its Compose project, so
removing the global hook let two projects run alongside local verification.

The first parallel deployment exposed a second collision. Both tests pointed
at the same LevelDB directory when they started in the same worktree. Giving
each test invocation a temporary private-state directory let both Ledger 9
deployments complete while verification ran. Both cases resolved their DID at
the deployment block and observed its absence at the preceding block.

The strict light pipeline already calls the core lane. The separate core
invocation ran the same checks again because only the API lane consumes the
light-mode flag. The runner contract now checks that core runs once. Keep the
standalone core command for focused work and the full API integration job for
hosted CI.

The repository-wide workflow inventory and broader CI consolidation remain
under #442. Measure those lanes separately before removing further checks.
