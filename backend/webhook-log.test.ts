import { describe, it, expect, beforeEach } from "vitest";
import { webhookLog, DeliveryRecord } from "./webhook-log";

describe("webhook-log", () => {
    beforeEach(() => {
        // Clear all stacks by getting all records and clearing them
        // (ring buffer is module-level singleton, so we clear known stacks)
        webhookLog.clearStack("test-stack");
        webhookLog.clearStack("test-stack-2");
    });

    it("adds and retrieves records", () => {
        const record: DeliveryRecord = {
            timestamp: Date.now(),
            sourceIP: "127.0.0.1",
            signatureValid: true,
            ref: "refs/heads/main",
            deployed: true,
            duration: 123,
        };

        webhookLog.addRecord("test-stack", record);
        const records = webhookLog.getRecords("test-stack");

        expect(records).toHaveLength(1);
        expect(records[0].signatureValid).toBe(true);
        expect(records[0].deployed).toBe(true);
        expect(records[0].duration).toBe(123);
    });

    it("ring buffer maxes at 10", () => {
        for (let i = 0; i < 15; i++) {
            webhookLog.addRecord("test-stack", {
                timestamp: i,
                sourceIP: "127.0.0.1",
                signatureValid: true,
                ref: "refs/heads/main",
                deployed: true,
                duration: i,
            });
        }

        const records = webhookLog.getRecords("test-stack");
        expect(records).toHaveLength(10);
    });

    it("FIFO order: newest records come first", () => {
        for (let i = 0; i < 5; i++) {
            webhookLog.addRecord("test-stack", {
                timestamp: i,
                sourceIP: "127.0.0.1",
                signatureValid: true,
                ref: "refs/heads/main",
                deployed: true,
                duration: i,
            });
        }

        const records = webhookLog.getRecords("test-stack");
        // Most recent should be first (timestamp 4)
        expect(records[0].timestamp).toBe(4);
        // Oldest should be last (timestamp 0)
        expect(records[4].timestamp).toBe(0);
    });

    it("clearStack: removes all records for a stack", () => {
        webhookLog.addRecord("test-stack", {
            timestamp: Date.now(),
            sourceIP: "127.0.0.1",
            signatureValid: true,
            ref: "refs/heads/main",
            deployed: true,
            duration: 100,
        });

        webhookLog.clearStack("test-stack");
        const records = webhookLog.getRecords("test-stack");
        expect(records).toHaveLength(0);
    });

    it("getRecords for unknown stack: returns empty array", () => {
        const records = webhookLog.getRecords("nonexistent");
        expect(records).toEqual([]);
    });

    it("independent stacks: records don't leak between stacks", () => {
        webhookLog.addRecord("test-stack", {
            timestamp: 1,
            sourceIP: "127.0.0.1",
            signatureValid: true,
            ref: "refs/heads/main",
            deployed: true,
            duration: 100,
        });
        webhookLog.addRecord("test-stack-2", {
            timestamp: 2,
            sourceIP: "10.0.0.1",
            signatureValid: false,
            ref: "refs/heads/dev",
            deployed: false,
            duration: 50,
        });

        expect(webhookLog.getRecords("test-stack")).toHaveLength(1);
        expect(webhookLog.getRecords("test-stack-2")).toHaveLength(1);
        expect(webhookLog.getRecords("test-stack")[0].sourceIP).toBe("127.0.0.1");
        expect(webhookLog.getRecords("test-stack-2")[0].sourceIP).toBe("10.0.0.1");
    });
});
