import "reflect-metadata"
import { describe, it, expect, beforeEach } from "@jest/globals";

import { NormalizeIntentStage } from "@/wisdom/orchestration/stage/normalizeIntent.stage";
import { WisdomPipelineContext } from "@/wisdom/orchestration/wisdomPipeline.context";
import { SemanticContext } from "@/wisdom/semantic/semantic-context";
import { AgentAction } from "@/wisdom/shared/enums/action.enum";
import { AIDomain } from "@/wisdom/shared/enums/domain.enum";
import { EntityType } from "@/wisdom/shared/enums/entity-type.enum";
import { BookingState } from "@/core/booking/domain/state/booking-state";

describe("NormalizeIntentStage", () => {
    let stage: NormalizeIntentStage;

    beforeEach(() => {
        stage = new NormalizeIntentStage();
    });

    function makeContext(
        rawInput: string,
        options?: {
            action?: AgentAction;
            bookingStatus?: BookingState;
            listingId?: string;
            entities?: any[];
        },
    ): WisdomPipelineContext {
        const semantic = new SemanticContext(
            rawInput,
            options?.entities ?? [],
            {
                type: options?.action ?? AgentAction.GENERAL,
                confidence: 0.5,
            },
            0.5,
            AIDomain.GENERAL,
            true,
        );

        return {
            request: {} as any,
            resolvedSemantic: semantic,
            memoryContext: {} as any,
            startTime: Date.now(),
            sessionMemory: options?.bookingStatus
                ? {
                    bookingDraft: {
                        status: options.bookingStatus,
                        listingId: options.listingId,
                    },
                } as any
                : undefined,
        };
    }

    it("should not interpret a statement about confirming a reservation as a booking request", async () => {
        const ctx = makeContext("予約は確認いたしました。");

        await stage.execute(ctx);

        expect(ctx.resolvedSemantic!.action!.type).toBe(
            AgentAction.GENERAL,
        );
    });

    it("should not interpret a reservation confirmation statement as a booking request when awaiting dates", async () => {
        const ctx = makeContext("予約は確認いたしました。", {
            bookingStatus: BookingState.AWAITING_DATES,
            listingId: "listing-1",
        });

        await stage.execute(ctx);

        expect(ctx.resolvedSemantic!.action!.type).toBe(
            AgentAction.GENERAL,
        );
    });

    it("should recognize an explicit Japanese booking request", async () => {
        const ctx = makeContext("予約したいです");

        await stage.execute(ctx);

        expect(ctx.resolvedSemantic!.action!.type).toBe(
            AgentAction.CREATE_BOOKING,
        );
    });

    it("should recognize a direct request to reserve a listing", async () => {
        const ctx = makeContext("この宿を予約してください");

        await stage.execute(ctx);

        expect(ctx.resolvedSemantic!.action!.type).toBe(
            AgentAction.CREATE_BOOKING,
        );
    });

    it("should recognize a polite question asking to make a reservation", async () => {
        const ctx = makeContext("この宿を予約してもいいですか");

        await stage.execute(ctx);

        expect(ctx.resolvedSemantic!.action!.type).toBe(
            AgentAction.CREATE_BOOKING,
        );
    });

    it("should recognize a polite request to make a reservation", async () => {
        const ctx = makeContext("予約をお願いできますか");

        await stage.execute(ctx);

        expect(ctx.resolvedSemantic!.action!.type).toBe(
            AgentAction.CREATE_BOOKING,
        );
    });

    it("should continue an existing booking when dates are provided", async () => {
        const ctx = makeContext("2027年7月25日から27日まで", {
            bookingStatus: BookingState.AWAITING_DATES,
            listingId: "listing-1",
            entities: [{ type: EntityType.DATE_RANGE, value: "2027-07-25/2027-07-27" }],
        });

        await stage.execute(ctx);

        expect(ctx.resolvedSemantic!.action!.type).toBe(
            AgentAction.CREATE_BOOKING,
        );
    });

    it("should continue an existing booking after a contextual acknowledgement", async () => {
        const ctx = makeContext("お願いします", {
            bookingStatus: BookingState.AWAITING_DATES,
            listingId: "listing-1",
        });

        await stage.execute(ctx);

        expect(ctx.resolvedSemantic!.action!.type).toBe(
            AgentAction.CREATE_BOOKING,
        );
    });

    it("should preserve a new listing search instead of restoring booking intent", async () => {
        const ctx = makeContext("東京のホテルを探してください", {
            action: AgentAction.SEARCH_LISTING,
            bookingStatus: BookingState.AWAITING_DATES,
            listingId: "listing-1",
        });

        await stage.execute(ctx);

        expect(ctx.resolvedSemantic!.action!.type).toBe(
            AgentAction.SEARCH_LISTING,
        );
    });

    it("should preserve an explicit payment action", async () => {
        const ctx = makeContext("支払いをお願いします", {
            action: AgentAction.PROCESS_PAYMENT,
            bookingStatus: BookingState.AWAITING_DATES,
            listingId: "listing-1",
        });

        await stage.execute(ctx);

        expect(ctx.resolvedSemantic!.action!.type).toBe(
            AgentAction.PROCESS_PAYMENT,
        );
    });
});
