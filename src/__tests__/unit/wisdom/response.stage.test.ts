//src/__tests__/unit/wisdom/response.stage.test.ts


import "reflect-metadata";
import { describe, it, expect } from "@jest/globals";
import { ResponseStage } from "@/wisdom/orchestration/stage/response.stage";
import { AIDomain } from "@/wisdom/shared/enums/domain.enum";

describe("ResponseStage", () => {
  const stage = new ResponseStage();

  it("preserves fallback error metadata from GeneralAgent", async () => {
    const ctx = {
      startTime: Date.now() - 100,
      rawResult: {
        success: true,
        domain: AIDomain.GENERAL,
        primaryAction: { name: "GENERAL", confidence: 0.5 },
        summary: "申し訳ありません。現在応答できません。",
        artifacts: [],
        metadata: {
          error: true,
          model: "fallback",
        },
      },
    } as any;

    await stage.execute(ctx);

    expect(ctx.response.success).toBe(true);
    expect(ctx.response.metadata.error).toBe(true);
    expect(ctx.response.metadata.model).toBe("fallback");
    expect(ctx.response.summary).toContain("申し訳ありません");
  });

  it("keeps normal response successful without an error flag", async () => {
    const ctx = {
      startTime: Date.now() - 100,
      rawResult: {
        success: true,
        domain: AIDomain.GENERAL,
        primaryAction: { name: "GENERAL", confidence: 0.9 },
        summary: "こんにちは。",
        artifacts: [],
      },
    } as any;

    await stage.execute(ctx);

    expect(ctx.response.success).toBe(true);
    expect(ctx.response.summary).toBe("こんにちは。");
    expect(ctx.response.metadata.error).toBeUndefined();
    expect(ctx.response.metadata.model).toBeUndefined();
  });
});
