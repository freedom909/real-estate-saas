
import {
  WebSocketServer,
  WebSocket,
} from "ws";
import type { Server } from "http";
import type { IncomingMessage } from "http";
import type { Duplex } from "stream";

import { container } from "tsyringe";

import { SpeechRecognizer } from "../../domain/services/speech.recognizer";
import { SpeechSynthesizer } from "../../domain/services/speech.synthesizer";

import { ChatUseCase } from "../../../wisdom/application/usecases/chat.use-case";
import { AIRequestFactory } from "../../../wisdom/resolvers/aiRequest.factory";
import { WISDOM_TOKENS } from "../../../wisdom/container/tokens/wisdom.tokens";

import getUserFromToken from "@/infrastructure/auth/getUserFromToken";

interface VoiceMessage {
  type: "audio" | "text" | "config";
  data?: ArrayBuffer | string;
  language?: string;
  voice?: string;
}

interface AuthenticatedVoiceUser {
  userId: string;
  sessionId: string;
  tenantId?: string | null;
  email?: string;
  role?: string;
  type?: string;
}

interface VoiceConnection {
  user: AuthenticatedVoiceUser;
  language: string;
  voice: string;
  audioChunks: Buffer[];
}

function getCookie(
  cookieHeader: string | undefined,
  name: string,
): string | null {
  if (!cookieHeader) return null;

  for (const item of cookieHeader.split(";")) {
    const separator = item.indexOf("=");

    if (separator < 0) continue;

    const key = item.slice(0, separator).trim();

    if (key === name) {
      try {
        return decodeURIComponent(item.slice(separator + 1).trim());
      } catch {
        return null;
      }
    }
  }

  return null;
}

function rejectUpgrade(
  socket: Duplex,
  status: number,
  message: string,
): void {
  if (socket.destroyed) return;

  socket.write(
    `HTTP/1.1 ${status} ${message}\r\n` +
    "Connection: close\r\n" +
    "Content-Length: 0\r\n\r\n",
  );

  socket.destroy();
}

async function authenticateUpgrade(
  request: IncomingMessage,
): Promise<AuthenticatedVoiceUser | null> {
  const token = getCookie(request.headers.cookie, "accessToken");

  if (!token) return null;

  // Reuse the existing JWT verification logic.
  const decoded = await getUserFromToken({
    headers: {
      authorization: `Bearer ${token}`,
    },
  });

  if (!decoded?.userId || !decoded?.sessionId) {
    return null;
  }

  return {
    userId: String(decoded.userId),
    sessionId: String(decoded.sessionId),
    tenantId: decoded.tenantId
      ? String(decoded.tenantId)
      : null,
    email: decoded.email,
    role: decoded.role,
    type: decoded.type,
  };
}

export function setupVoiceWebSocket(server: Server): void {
  const wss = new WebSocketServer({
    noServer: true,
  });
 const authenticatedUsers = new WeakMap<
  WebSocket,
  AuthenticatedVoiceUser
>();
  const allowedOrigins = (
    process.env.VOICE_ALLOWED_ORIGINS ||
    "http://localhost:3000"
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  server.on("upgrade", async (request, socket, head) => {
    const pathname = new URL(
      request.url || "/",
      "http://localhost",
    ).pathname;

    if (pathname !== "/ws/voice") {
      return;
    }

    try {
      const origin = request.headers.origin;

      // Protect browser connections against cross-site WebSocket hijacking.
      if (origin && !allowedOrigins.includes(origin)) {
        rejectUpgrade(socket, 403, "Forbidden");
        return;
      }

      const user = await authenticateUpgrade(request);

      if (!user) {
        rejectUpgrade(socket, 401, "Unauthorized");
        return;
      }
wss.handleUpgrade(request, socket, head, (ws) => {
  authenticatedUsers.set(ws, user);
  wss.emit("connection", ws, request);
});
    } catch (error) {
      console.error("[Voice WS] Authentication failed:", error);
      rejectUpgrade(socket, 401, "Unauthorized");
    }
  });

  wss.on(
    "connection",
  (
    ws: WebSocket,
    _request: IncomingMessage,
  ) => {
    const user = authenticatedUsers.get(ws);

    if (!user) {
      console.error("[Voice WS] Missing authenticated user");
      ws.close(1008, "Unauthorized");
      return;
    }

    console.log("[Voice WS] Authenticated connection:", {
      userId: user.userId,
      sessionId: user.sessionId,
    });

    const connection: VoiceConnection = {
      user,
      language: "ja",
      voice: "Shimmer",
      audioChunks: [],
    };


      ws.on("message", async (message: Buffer, isBinary: boolean) => {
        try {
          if (isBinary) {
            connection.audioChunks.push(message);
            return;
          }

          const msg: VoiceMessage = JSON.parse(message.toString());

          switch (msg.type) {
            case "config":
              connection.language = msg.language || "ja";
              connection.voice = msg.voice || "Shimmer";

              ws.send(JSON.stringify({
                type: "config_ack",
                language: connection.language,
                voice: connection.voice,
              }));
              break;

            case "audio":
              if (connection.audioChunks.length > 0) {
                const audio = Buffer.concat(connection.audioChunks);
                connection.audioChunks.length = 0;

                await processVoiceChat(ws, audio, connection);
              }
              break;

            case "text":
              if (typeof msg.data !== "string" || !msg.data.trim()) {
                break;
              }

              await processTextChat(ws, msg.data, connection);
              break;
          }
        } catch (error) {
          console.error("[Voice WS] Message processing failed:", error);

          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              type: "error",
              text: "Failed to process voice data",
            }));
          }
        }
      });

      ws.on("close", () => {
        connection.audioChunks.length = 0;

        console.log("[Voice WS] Disconnected:", {
          userId: user.userId,
          sessionId: user.sessionId,
        });
      });
    },
  );
}

async function executeWisdomChat(
  transcript: string,
  connection: VoiceConnection,
): Promise<string> {
  const factory = container.resolve(AIRequestFactory);

  const aiRequest = factory.create("voice", {
    transcript,

    identity: {
      user: connection.user,
      tenant: connection.user.tenantId ?? null,
    },

    runtime: {
      session: {
        id: connection.user.sessionId,
      },
      locale: connection.language,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },

    resources: {},
  });

  const chatUseCase = container.resolve<ChatUseCase>(
    WISDOM_TOKENS.chatUseCase,
  );

  const result = await chatUseCase.execute(aiRequest);

  return result.summary;
}

async function processVoiceChat(
  ws: WebSocket,
  audioBuffer: Buffer,
  connection: VoiceConnection,
): Promise<void> {
  const recognizer = container.resolve(SpeechRecognizer);
  const synthesizer = container.resolve(SpeechSynthesizer);

  ws.send(JSON.stringify({
    type: "processing",
    step: "recognizing",
  }));

  const transcript = await recognizer.recognize(
    audioBuffer,
    connection.language,
  );

  ws.send(JSON.stringify({
    type: "transcript",
    text: transcript,
  }));

  ws.send(JSON.stringify({
    type: "processing",
    step: "thinking",
  }));

  const response = await executeWisdomChat(
    transcript,
    connection,
  );

  ws.send(JSON.stringify({
    type: "response",
    text: response,
  }));

  ws.send(JSON.stringify({
    type: "processing",
    step: "synthesizing",
  }));

  const responseAudio = await synthesizer.synthesize(
    response,
    connection.language,
    connection.voice,
  );

  if (ws.readyState === WebSocket.OPEN) {
    ws.send(responseAudio);
  }
}

async function processTextChat(
  ws: WebSocket,
  text: string,
  connection: VoiceConnection,
): Promise<void> {
  const synthesizer = container.resolve(SpeechSynthesizer);

  ws.send(JSON.stringify({
    type: "processing",
    step: "thinking",
  }));

  const response = await executeWisdomChat(text, connection);

  ws.send(JSON.stringify({
    type: "response",
    text: response,
  }));

  ws.send(JSON.stringify({
    type: "processing",
    step: "synthesizing",
  }));

  const responseAudio = await synthesizer.synthesize(
    response,
    connection.language,
    connection.voice,
  );

  if (ws.readyState === WebSocket.OPEN) {
    ws.send(responseAudio);
  }
}
