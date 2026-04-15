import { describe, it, expect } from "vitest";
import crypto from "crypto";

describe("HMAC validation", () => {
    const secret = "a".repeat(64);
    const payload = JSON.stringify({
        ref: "refs/heads/main",
        deleted: false,
        head_commit: { id: "abc123" },
    });

    function sign(payload: string, secret: string): string {
        return "sha256=" + crypto.createHmac("sha256", secret).update(payload).digest("hex");
    }

    function verify(signature: string, payload: string, secret: string): boolean {
        const expected = sign(payload, secret);
        try {
            const sigBuffer = Buffer.from(signature);
            const expectedBuffer = Buffer.from(expected);
            if (sigBuffer.length !== expectedBuffer.length) {
                return false;
            }
            return crypto.timingSafeEqual(sigBuffer, expectedBuffer);
        } catch {
            return false;
        }
    }

    it("correct signature: accepted", () => {
        const signature = sign(payload, secret);
        expect(verify(signature, payload, secret)).toBe(true);
    });

    it("wrong secret: rejected with 401 equivalent", () => {
        const signature = sign(payload, "wrong-secret-pad-to-64-chars-xxxxxxxxxxxxxxxxxxxx");
        expect(verify(signature, payload, secret)).toBe(false);
    });

    it("tampered payload: rejected", () => {
        const signature = sign(payload, secret);
        const tamperedPayload = payload.replace("abc123", "tampered");
        expect(verify(signature, tamperedPayload, secret)).toBe(false);
    });

    it("one byte flipped in signature: rejected", () => {
        const signature = sign(payload, secret);
        const sigBytes = Buffer.from(signature);
        sigBytes[sigBytes.length - 1] = sigBytes[sigBytes.length - 1] ^ 0xff;
        const flippedSig = sigBytes.toString();
        expect(verify(flippedSig, payload, secret)).toBe(false);
    });

    it("missing signature header: rejected", () => {
        expect(verify("", payload, secret)).toBe(false);
    });

    it("invalid signature format: rejected", () => {
        expect(verify("invalid", payload, secret)).toBe(false);
    });

    it("generates valid signatures deterministically", () => {
        const sig1 = sign(payload, secret);
        const sig2 = sign(payload, secret);
        expect(sig1).toBe(sig2);
        expect(sig1).toMatch(/^sha256=[0-9a-f]{64}$/);
    });
});
