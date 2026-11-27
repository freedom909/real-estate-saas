import { injectable, inject } from "tsyringe"
import mongoose, { Model } from "mongoose"
import SessionRepository from "./session.repo"
import { TOKENS_AUTH } from "@/modules/tokens/auth.tokens";
import { ISessionPort } from "../../domain/ports/session.port";
import { RiskEventModel } from "../models/riskEvent.model"
import { hash } from "@/infrastructure/utils/hash"
import RiskEventEntity from "../../domain/risk.event"

@injectable()
export class RiskEventRepo {
  constructor(
    @inject("RiskEventModel")
    private model: Model<RiskEventModel>,
    @inject("SessionRepository")
    private sessionRepo: SessionRepository,
    @inject(TOKENS_AUTH.ports.sessionPort)
    private sessionService: ISessionPort,
  ) { }
  async create(data: Partial<RiskEventModel>) {

    const doc = await this.model.create({

      userId: data.userId,

      eventType: data.eventData?.type,

      eventData: data.eventData?.data,

      ip: hash(data.ip as string),

      userAgent: hash(data.userAgent as string),

      deviceId: data.deviceId,

    })
    console.log("doc +++", doc)
    return this.toEntity(doc)

  }

  toEntity(doc: any): RiskEventEntity {

    return {
      id: doc._id.toString(),

      userId: doc.userId.toString(),

      type: doc.eventType, // ← 这里改成 type

      eventData: doc.eventData,

      ip: doc.ip,

      userAgent: doc.userAgent,

      deviceId: doc.deviceId,

      createdAt: doc.createdAt,

      updatedAt: doc.updatedAt,

      Type: "",
    }
  }

  async handleAction({
    severity,
    sessionId,
    userId,
  }: {
    severity: string;
    sessionId?: string;
    userId: string;
  }) {
    if (severity === "HIGH" && sessionId) {
      await this.sessionService.revokeSession(userId, sessionId);
    }
    if (severity === "MEDIUM") {
      // ⚠️ 可以标记风险（比如需要二次验证）
      console.log("⚠️ Medium risk detected");
    }
    // LOW → 只记录
  }

  async findRecentDevices(userId: string): Promise<string[]> {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const sessions = await this.sessionRepo.findRecentSessions({
      userId,
      since,
    });

    if (!sessions?.length) return [];

    return [
      ...new Set(
        sessions
          .map((s) => s.deviceId)
          .filter((id): id is string => Boolean(id))
      ),
    ] as string[];
  }

  async getLastLoginIp(userId: string): Promise<string | null> {
    const lastEvent = await this.model
      .findOne({
        userId, // ✅ 直接用 string
        "eventData.type": "LOGIN_SUCCESS",
        ip: { $ne: null }
      })
      .sort({ createdAt: -1 })
      .select("ip")
      .lean();

    return lastEvent?.ip ?? null;
  }

  async handleRefreshTokenReuse(data: {
    familyId: string;
    reusedJti: string;
    userId: string;
    sessionId: string;
  }) {
    const { familyId, reusedJti, userId, sessionId } = data;

    if (!userId || !sessionId) {
      throw new Error("userId and sessionId are required");
    }

    // Reuse detected: revoke the session and record the risk event.
    await this.sessionService.revokeSession(userId, sessionId);

    await this.model.create({
      eventType: "TOKEN_REUSE",
      userId,
      severity: "HIGH",
      eventData: {
        reusedJti,
        familyId,
      },
    });
  }
}
