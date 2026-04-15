import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import os from "os";
import { loadMetadata, saveMetadata, generateWebhookSecret } from "./stack-metadata";

describe("stack-metadata", () => {
    let tmpDir: string;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stack-metadata-test-"));
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it("round-trip save/load: metadata persists correctly", () => {
        const metadata = {
            source: "git" as const,
            git: {
                url: "https://github.com/owner/repo.git",
                branch: "main",
                webhookSecret: "a".repeat(64),
            },
            traefik: {
                enabled: true,
                subdomain: "app",
                service: "web",
                port: 80,
                baseDomainOverride: null,
            },
        };

        saveMetadata(tmpDir, metadata);
        const loaded = loadMetadata(tmpDir);

        expect(loaded.source).toBe("git");
        expect(loaded.git?.url).toBe("https://github.com/owner/repo.git");
        expect(loaded.git?.branch).toBe("main");
        expect(loaded.git?.webhookSecret).toBe("a".repeat(64));
        expect(loaded.traefik?.enabled).toBe(true);
        expect(loaded.traefik?.subdomain).toBe("app");
        expect(loaded.traefik?.port).toBe(80);
    });

    it("default shape for missing file: returns local defaults", () => {
        const loaded = loadMetadata(tmpDir);

        expect(loaded.source).toBe("local");
        expect(loaded.git).toBeUndefined();
        expect(loaded.traefik?.enabled).toBe(false);
        expect(loaded.traefik?.subdomain).toBe("");
        expect(loaded.traefik?.service).toBe("");
        expect(loaded.traefik?.port).toBe(0);
    });

    it("secret generation: produces 64 hex chars", () => {
        const secret = generateWebhookSecret();
        expect(secret).toMatch(/^[0-9a-f]{64}$/);
    });

    it("secret generation: each call produces a unique secret", () => {
        const s1 = generateWebhookSecret();
        const s2 = generateWebhookSecret();
        expect(s1).not.toBe(s2);
    });

    it("corrupt JSON file: returns defaults gracefully", () => {
        fs.writeFileSync(path.join(tmpDir, ".dockge-stack.json"), "not json{{{", "utf-8");
        const loaded = loadMetadata(tmpDir);
        expect(loaded.source).toBe("local");
    });

    it("partial metadata: missing fields filled with defaults", () => {
        fs.writeFileSync(
            path.join(tmpDir, ".dockge-stack.json"),
            JSON.stringify({ source: "git" }),
            "utf-8",
        );
        const loaded = loadMetadata(tmpDir);
        expect(loaded.source).toBe("git");
        expect(loaded.traefik?.enabled).toBe(false);
    });
});
