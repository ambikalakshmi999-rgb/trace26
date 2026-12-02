# Trace26

Trace26 is an ALK26 QA workspace for moving defects from reproduction to verification. The board shows New, In progress, Ready for QA and Verified. Open a card’s reproduction details to see the expected and actual behavior. Use Test execution to record Pass, Fail or Blocked against a case and review the results.

![Defect board with sample reports](docs/workflow.png)

### Reproduce the flow

1. On Node 24+, temporarily set `APP_PASSWORD` to a password of at least 12 characters. Run `node server.mjs user workspace-admin admin` and unset the variable.
2. Run `npm start` and sign in at http://127.0.0.1:3000.
3. In Workspace, report a defect, add its steps, and update the status to Ready for QA. Check that it appears in the corresponding column.
4. Enter a test case and record its execution result. The pass count treats Pass and Fail as completed executions and shows blocked cases separately.

Each case stores its latest manual result. There is no historical execution ledger or automated test integration. The development suite runs via `npm test`.
