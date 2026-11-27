import { inject, injectable } from "tsyringe";
import { Redis } from "ioredis";

import { TOKENS_INFRA } from "@/modules/tokens/infra.tokens";
import { hash } from "@/infrastructure/utils/hash";

export interface RefreshTokenData {
  userId: string;
  token: string;
  sessionId: string;
  deviceId: string;
  ttl: number;
  issuedAt: Date;
}

export interface RefreshTokenMeta {
  userId: string;
  sessionId: string;
  deviceId: string;
  issuedAt?: string;
}

@injectable()
export default class RedisRefreshTokenRepo {
  constructor(
    @inject(TOKENS_INFRA.infra.redis)
    private redis: Redis
  ) {}

  /**
   * Atomically consume a refresh token (single-use):
   * reads its metadata and deletes it in one Lua script.
   * Returns null when the token is unknown or already consumed (reuse).
   */
  async consume(token: string): Promise<RefreshTokenMeta | null> {
    const h = hash(token);

    const luaScript = `
      local userId = redis.call("HGET", KEYS[1], "userId")
      local sessionId = redis.call("HGET", KEYS[1], "sessionId")
      local deviceId = redis.call("HGET", KEYS[1], "deviceId")
      local issuedAt = redis.call("HGET", KEYS[1], "issuedAt")

      if not userId or not sessionId or not deviceId then
        return nil
      end

      redis.call("DEL", KEYS[1])
      redis.call("SREM", "user:" .. userId .. ":refreshTokens", ARGV[1])
      redis.call("SREM", "user:" .. userId .. ":devices:" .. deviceId, sessionId)

      return { userId, sessionId, deviceId, issuedAt or "" }
    `;

    const result = await this.redis.eval(
      luaScript,
      1,
      `refresh:${h}`,
      h
    ) as string[] | null;

    if (!result) {
      return null;
    }

    return {
      userId: result[0],
      sessionId: result[1],
      deviceId: result[2],
      issuedAt: result[3] || undefined,
    };
  }


async save({
  userId,
  token,
  sessionId,
  deviceId,
  ttl,
  issuedAt,
}: RefreshTokenData): Promise<void> {
  const h = hash(token);

  const pipeline = this.redis.pipeline();

  pipeline.hset(`refresh:${h}`, {
    userId,
    sessionId,
    deviceId,
    issuedAt: issuedAt?.toISOString(),
  });

  pipeline.expire(`refresh:${h}`, ttl);

  pipeline.sadd(`user:${userId}:refreshTokens`, h);

  pipeline.sadd(
    `user:${userId}:devices:${deviceId}`,
    sessionId
  );

  const results = await pipeline.exec();

  // Check whether the pipeline returned any results.
  if (!results) {
    throw new Error("Redis refresh token save returned no results");
  }

  // Check every Redis command individually.
  const errors = results
    .map(([error], index) => ({
      index,
      error,
    }))
    .filter((item) => item.error !== null);

  if (errors.length > 0) {
    console.error(
      "[RedisRefreshTokenRepo] Save pipeline errors:",
      errors
    );

    throw new Error(
      `Failed to save refresh token in Redis: ${errors.length} command(s) failed`
    );
  }
}


  async get(token: string): Promise<Partial<RefreshTokenMeta>> {
    return this.redis.hgetall(`refresh:${hash(token)}`);
  }

  async delete(token: string): Promise<void> {
    const h = hash(token);
    const meta: Partial<RefreshTokenMeta> = await this.redis.hgetall(`refresh:${h}`);
    if (!meta.userId) return;

    const pipeline = this.redis.pipeline();
    pipeline.del(`refresh:${h}`);
    pipeline.srem(`user:${meta.userId}:refreshTokens`, h);
    pipeline.srem(
      `user:${meta.userId}:devices:${meta.deviceId}`,
      meta.sessionId as string
    );

    await pipeline.exec();
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
  
  if (!userId || !sessionId) {
    throw new Error("userId and sessionId are required");
  }

  const userTokenSet = `user:${userId}:refreshTokens`;

  // Read only this user's token index.
  const hashes = await this.redis.smembers(userTokenSet);

  const pipeline = this.redis.pipeline();
  let commandCount = 0;

  for (const h of hashes) {
    const tokenKey = `refresh:${h}`;
    const meta = await this.redis.hgetall(tokenKey);

    // Remove stale user-index entries.
    if (!meta.userId) {
      pipeline.srem(userTokenSet, h);
      commandCount += 1;
      continue;
    }

    // Verify both ownership and session association.
    if (
      meta.userId !== userId ||
      meta.sessionId !== sessionId
    ) {
      continue;
    }

    // Delete the token and both related indexes.
    pipeline.del(tokenKey);
    pipeline.srem(userTokenSet, h);
    pipeline.srem(
      `user:${userId}:devices:${meta.deviceId}`,
      sessionId
    );

    commandCount += 3;
  }

  // Nothing to clean up is a successful idempotent result.
  if (commandCount === 0) {
    return;
  }

  const results = await pipeline.exec();

  if (!results) {
    throw new Error("Redis session revoke pipeline returned no results");
  }

  const failed = results.filter(([error]) => error !== null);

  if (failed.length > 0) {
    throw new Error(
      `Redis session revoke failed for ${failed.length} command(s)`
    );
  }
}

  
  
/**
 * Cleanup a refresh token and all related Redis indexes.
 *
 * Designed for compensating a partially failed save operation.
 */
async cleanupSessionRefreshToken(input: {
  userId: string;
  sessionId: string;
  deviceId: string;
  token: string;
}): Promise<void> {
  const h = hash(input.token);

  const pipeline = this.redis.pipeline();

  pipeline.del(`refresh:${h}`);

  pipeline.srem(
    `user:${input.userId}:refreshTokens`,
    h
  );

  pipeline.srem(
    `user:${input.userId}:devices:${input.deviceId}`,
    input.sessionId
  );

  const results = await pipeline.exec();

  if (!results) {
    throw new Error("Redis cleanup pipeline returned no results");
  }

  const failed = results.filter(([error]) => error !== null);

  if (failed.length > 0) {
    throw new Error(
      `Redis cleanup failed for ${failed.length} command(s)`
    );
  }
}


  async revokeDevice(userId: string, deviceId: string): Promise<void> {
    const sessions = await this.redis.smembers(
      `user:${userId}:devices:${deviceId}`
    );

    for (const sid of sessions) {
      await this.revokeSession(userId, sid);
    }

    await this.redis.del(
      `user:${userId}:devices:${deviceId}`
    );
  }

  async revokeAll(userId: string): Promise<void> {
    const hashes = await this.redis.smembers(
      `user:${userId}:refreshTokens`
    );

    const pipeline = this.redis.pipeline();
    hashes.forEach((h) =>
      pipeline.del(`refresh:${h}`)
    );
    pipeline.del(`user:${userId}:refreshTokens`);
    await pipeline.exec();
  }
}
