// src/__tests__/unit/wisdom/agents/general.agent.test.ts


import "reflect-metadata";

import { describe, it, expect, jest, beforeEach } from "@jest/globals";

import { GeneralAgent } from "@/wisdom/agents/general.agent";
import { SemanticContext } from "@/wisdom/semantic/semantic-context";
import { AIDomain } from "@/wisdom/shared/enums/domain.enum";
import { AIContext } from "@/wisdom/contracts/ai-context";

describe("GeneralAgent", () => {
 const generateText = jest.fn<(params: { prompt: string }) => Promise<string>>();

  let agent: GeneralAgent;

  const semantic = new SemanticContext(
    "こんにちは",
    [],
    null,
    0.5,
    AIDomain.GENERAL,
    false
  );

  const context = {} as AIContext;

  beforeEach(() => {
    jest.clearAllMocks();
    agent = new GeneralAgent({ generateText } as any);
  });

  it("returns the LLM response when generation succeeds", async () => {
    generateText.mockResolvedValue("こんにちは。何かお手伝いできますか？");

    const result = await agent.execute(semantic, context);

    expect(result.success).toBe(true);
    expect(result.domain).toBe(AIDomain.GENERAL);
    expect(result.summary).toBe("こんにちは。何かお手伝いできますか？");
    expect(result.metadata?.error).toBeUndefined();
  });

  it("returns a fallback response when OpenAI throws a 401 error", async () => {
    generateText.mockRejectedValue(
      new Error("401 Your API key has expired")
    );

    const result = await agent.execute(semantic, context);

    expect(result.success).toBe(true);
    expect(result.domain).toBe(AIDomain.GENERAL);
    expect(result.summary).toContain("申し訳ありません");
    expect(result.metadata?.error).toBe(true);
    expect(result.metadata?.model).toBe("fallback");
  });

  it.each(["", "   ", "\n\t"])(
    "returns a fallback response when LLM returns an empty value: %j",
    async (response) => {
      generateText.mockResolvedValue(response);

      const result = await agent.execute(semantic, context);

      expect(result.success).toBe(true);
      expect(result.summary).toContain("申し訳ありません");
    }
  );
});
