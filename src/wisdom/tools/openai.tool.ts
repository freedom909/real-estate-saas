// src/wisdom/tools/openai.tool.ts


import { injectable } from "tsyringe";
import OpenAI from "openai";
import { IOpenAITool } from "./IOpenAI.tool";

/**
 * Tool for interacting with OpenAI API.
 */
@injectable()
export class OpenAITool implements IOpenAITool {
  private client?: OpenAI;

  constructor() {
    // OpenAI Client is initialized lazily.
    // Missing API keys should not prevent DI container initialization.
  }

  private getClient(): OpenAI {
    if (this.client) {
      return this.client;
    }

    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      throw new Error("Missing OPENAI_API_KEY environment variable.");
    }

    this.client = new OpenAI({ apiKey });

    return this.client;
  }

  async generateText(params: { prompt: string }): Promise<string> {
    const client = this.getClient();

    const response = await client.chat.completions.create({
      model: "gpt-4o",
      messages: [{ role: "user", content: params.prompt }],
      temperature: 0.7,
    });

    return response.choices[0]?.message?.content || "";
  }
}
