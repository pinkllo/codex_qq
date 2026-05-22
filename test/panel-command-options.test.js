import test from "node:test";
import assert from "node:assert/strict";
import { parseFeatureLines, readCommandOptions } from "../src/panel-command-options.js";

test("parseFeatureLines converts Codex feature table rows", () => {
  const rows = parseFeatureLines(`
terminal_resize_reflow                 experimental       true
apps_mcp_path_override                 under development false
apply_patch_freeform                   removed            false
`);
  assert.deepEqual(rows, [
    { key: "terminal_resize_reflow", stage: "experimental", enabled: true },
    { key: "apps_mcp_path_override", stage: "under development", enabled: false },
    { key: "apply_patch_freeform", stage: "removed", enabled: false },
  ]);
});

test("readCommandOptions builds permission option groups", async () => {
  const payload = await readCommandOptions({
    command: "/permissions",
    config: { codexArgs: ["exec", "--sandbox", "workspace-write", "--ask-for-approval", "never"] },
  });
  const byGroup = new Map(payload.groups.map((group) => [group.key, group]));
  assert.equal(payload.kind, "groups");
  assert.equal(byGroup.get("sandbox").current, "workspace-write");
  assert.equal(byGroup.get("approval").current, "never");
});
