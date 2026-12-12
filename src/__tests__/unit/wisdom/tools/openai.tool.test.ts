// src/__tests__/unit/wisdom/tools/openai.tool.test.ts


import "reflect-metadata";
import { describe, it, expect, afterEach } from "@jest/globals";
import { OpenAITool } from "@/wisdom/tools/openai.tool";

describe("OpenAITool", () => {
  const originalApiKey = process.env.OPENAI_API_KEY;

  afterEach(() => {
    if (originalApiKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalApiKey;
    }
  });

  it("can be instantiated without OPENAI_API_KEY", () => {
    delete process.env.OPENAI_API_KEY;

    expect(() => new OpenAITool()).not.toThrow();
  });

  it("throws a clear error when generateText is called without API key", async () => {
    delete process.env.OPENAI_API_KEY;

    const tool = new OpenAITool();

    await expect(
      tool.generateText({ prompt: "こんにちは" })
    ).rejects.toThrow("Missing OPENAI_API_KEY environment variable.");
  });
});
