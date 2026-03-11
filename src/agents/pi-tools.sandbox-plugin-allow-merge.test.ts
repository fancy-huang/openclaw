import { describe, expect, it, vi } from "vitest";

vi.mock("@mariozechner/pi-ai/oauth", () => ({
  getOAuthApiKey: () => undefined,
  getOAuthProviders: () => [],
}));

const { mockApplyToolPolicyPipeline, mockBuildDefaultToolPolicyPipelineSteps } = vi.hoisted(() => ({
  mockApplyToolPolicyPipeline: vi.fn((args: { tools: unknown[] }) => args.tools),
  mockBuildDefaultToolPolicyPipelineSteps: vi.fn(() => []),
}));

vi.mock("./tool-policy-pipeline.js", () => ({
  applyToolPolicyPipeline: mockApplyToolPolicyPipeline,
  buildDefaultToolPolicyPipelineSteps: mockBuildDefaultToolPolicyPipelineSteps,
}));

vi.mock("../plugins/tools.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../plugins/tools.js")>();
  return {
    ...actual,
    getPluginToolMeta: (tool: { name: string }) =>
      tool.name === "read" ? { pluginId: "test-plugin", optional: false } : undefined,
  };
});

import { createOpenClawCodingTools } from "./pi-tools.js";

function createSandboxForTest() {
  return {
    enabled: true,
    sessionKey: "agent:test:slack:dm:u1",
    // Keep workspaceDir empty to avoid requiring fsBridge in this policy-focused test.
    workspaceDir: "",
    agentWorkspaceDir: "/tmp/openclaw-test-workspace",
    workspaceAccess: "rw",
    containerName: "sandbox-test",
    containerWorkdir: "/workspace",
    docker: { env: {} },
    tools: { allow: ["gateway"] },
    browserAllowHostControl: false,
  };
}

/**
 * Exercises the pluginAllowFromExplicitAlsoAllow + sandboxStepPolicy path in pi-tools.ts:
 * createOpenClawCodingTools is called with sandbox (non-empty tools.allow) and config with
 * tools.alsoAllow; we assert the sandbox step receives the merged allow list (sandbox allow
 * + plugin-resolved names from explicit alsoAllow). Pipeline is mocked so we only verify
 * the policy passed to the sandbox step, not the pipeline filter outcome.
 */
describe("sandbox plugin allow merge", () => {
  it("merges only plugin-resolved explicit alsoAllow entries into sandbox allow", () => {
    mockApplyToolPolicyPipeline.mockClear();
    const workspaceDir = "/tmp/openclaw-test-workspace";

    createOpenClawCodingTools({
      workspaceDir,
      // oxlint-disable-next-line typescript/no-explicit-any -- test fixture
      sandbox: createSandboxForTest() as any,
      // oxlint-disable-next-line typescript/no-explicit-any -- test fixture
      config: { tools: { profile: "messaging", alsoAllow: ["read", "exec"] } } as any,
    });

    expect(mockApplyToolPolicyPipeline).toHaveBeenCalled();
    const lastCall = mockApplyToolPolicyPipeline.mock.calls.at(-1);
    expect(lastCall).toBeDefined();

    const args = lastCall![0] as unknown as {
      steps: Array<{ label: string; policy?: { allow?: string[] } }>;
    };
    const sandboxStep = args.steps.find((step) => step.label === "sandbox tools.allow");
    expect(sandboxStep).toBeDefined();
    expect(sandboxStep!.policy).toBeDefined();
    expect(sandboxStep!.policy!.allow).toBeDefined();

    const allow = sandboxStep!.policy!.allow!.toSorted();
    // sandbox allow list ["gateway"] merged with plugin-resolved explicit alsoAllow ["read"]
    expect(allow).toEqual(["gateway", "read"]);
    // exec is in explicit alsoAllow but not plugin-resolved via getPluginToolMeta
    expect(allow).not.toContain("exec");
  });

  /**
   * Expands plugin-id selectors (e.g. alsoAllow: ["test-plugin"]) via expandPluginGroups
   * before merging into sandbox allow.
   * Fixture: getPluginToolMeta is mocked so the tool named "read" is the only plugin tool
   * (pluginId "test-plugin"). The base tool list from createOpenClawCodingTools includes
   * "read"; if that changes, this test will fail with the assertion below.
   */
  it("expands plugin-id selectors in explicit alsoAllow before sandbox merge", () => {
    mockApplyToolPolicyPipeline.mockClear();
    const workspaceDir = "/tmp/openclaw-test-workspace";

    createOpenClawCodingTools({
      workspaceDir,
      // oxlint-disable-next-line typescript/no-explicit-any -- test fixture
      sandbox: createSandboxForTest() as any,
      // oxlint-disable-next-line typescript/no-explicit-any -- test fixture
      config: { tools: { profile: "messaging", alsoAllow: ["test-plugin"] } } as any,
    });

    expect(mockApplyToolPolicyPipeline).toHaveBeenCalled();
    const lastCall = mockApplyToolPolicyPipeline.mock.calls.at(-1);
    expect(lastCall).toBeDefined();

    const args = lastCall![0] as unknown as {
      steps: Array<{ label: string; policy?: { allow?: string[] } }>;
    };
    const sandboxStep = args.steps.find((step) => step.label === "sandbox tools.allow");
    expect(sandboxStep).toBeDefined();
    expect(sandboxStep!.policy).toBeDefined();
    expect(sandboxStep!.policy!.allow).toBeDefined();

    const allow = sandboxStep!.policy!.allow!.toSorted();
    expect(
      allow,
      "Fixture: mocked plugin tool is 'read' (pluginId test-plugin). If base tool list no longer includes read, update mock or this assertion.",
    ).toContain("read");
    expect(allow).toEqual(["gateway", "read"]);
  });
});
