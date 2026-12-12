
// src/wisdom/agents/general.agent.ts

import { inject, injectable } from "tsyringe";
import { IDomainAgent } from "../contracts/agent";
import { SemanticContext } from "../semantic/semantic-context";
import { AIContext } from "../contracts/ai-context";
import { WisdomResponse } from "../contracts/response";
import { AIDomain } from "../shared/enums/domain.enum";
import { OpenAITool } from "@/wisdom/tools/openai.tool";
import { TOKENS_AI } from "@/modules/tokens/ai.tokens";

@injectable()
export class GeneralAgent implements IDomainAgent {
  constructor(
    @inject(TOKENS_AI.OpenAITool)
    private ai: OpenAITool,
  ) { }

  async execute(
    semantic: SemanticContext,
    _context: AIContext,
  ): Promise<WisdomResponse> {
    const prompt = `
You are an AI assistant for a minshuku (民宿) booking platform.
You MUST respond in Japanese (日本語).

The user said: "${semantic.rawInput}"

親切でフレンドリーな日本語で返答してください。ユーザーの意図が不明な場合は、
確認の質問をしてください。予約や物件操作を行いたい場合は、
利用可能なアクションを案内してください。

利用可能なアクション:
- 予約の作成、キャンセル、確定、完了、確認
- 物件のタイトル・説明・SEOの最適化
- 物件詳細の確認

簡潔に返答してください。
`;

    try {
      const response = await this.ai.generateText({ prompt });

      return {
        success: true,
        domain: AIDomain.GENERAL,
        primaryAction: {
          name: "GENERAL",
          confidence: semantic.confidence ?? 0,
        },
        summary:
          response?.trim() || "申し訳ありません。もう一度お話しいただけますか。",
        artifacts: [],
      };
    } catch (error) {
      console.error("[GeneralAgent] LLM execution failed:", error);

      // LLM 服务不可用时，正常返回一条可供客人阅读的回复。
      return {
        success: true,
        domain: AIDomain.GENERAL,
        primaryAction: {
          name: "GENERAL",
          confidence: semantic.confidence ?? 0,
        },
        summary:
          "申し訳ありません。ただいまAIアシスタントの応答に問題が発生しています。お手数ですが、少し時間をおいてからもう一度お試しください。",
        artifacts: [],
        metadata: {
          error: true,
          model: "fallback",
        },
      };
    }
  }
}
