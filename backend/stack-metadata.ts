import fs from "fs";
import path from "path";
import crypto from "crypto";

export interface TraefikConfig {
    enabled: boolean;
    subdomain: string;
    service: string;
    port: number;
    baseDomainOverride: string | null;
}

export interface GitConfig {
    url: string;
    branch: string;
    webhookSecret: string;
}

export interface StackMetadata {
    source: "local" | "git";
    git?: GitConfig;
    traefik?: TraefikConfig;
}

const METADATA_FILENAME = ".dockge-stack.json";

function getDefaultMetadata(): StackMetadata {
    return {
        source: "local",
        traefik: {
            enabled: false,
            subdomain: "",
            service: "",
            port: 0,
            baseDomainOverride: null,
        },
    };
}

/**
 * Load stack metadata from .dockge-stack.json sidecar file.
 * Returns default shape if the file doesn't exist.
 */
export function loadMetadata(stackDir: string): StackMetadata {
    const filePath = path.join(stackDir, METADATA_FILENAME);
    if (!fs.existsSync(filePath)) {
        return getDefaultMetadata();
    }
    try {
        const raw = fs.readFileSync(filePath, "utf-8");
        const parsed = JSON.parse(raw) as Partial<StackMetadata>;
        // Merge with defaults to handle missing fields
        const defaults = getDefaultMetadata();
        return {
            source: parsed.source ?? defaults.source,
            git: parsed.git,
            traefik: parsed.traefik ?? defaults.traefik,
        };
    } catch {
        return getDefaultMetadata();
    }
}

/**
 * Save stack metadata to .dockge-stack.json sidecar file.
 */
export function saveMetadata(stackDir: string, metadata: StackMetadata): void {
    const filePath = path.join(stackDir, METADATA_FILENAME);
    fs.writeFileSync(filePath, JSON.stringify(metadata, null, 4) + "\n", "utf-8");
}

/**
 * Generate a webhook secret — 64-char hex string (32 random bytes).
 */
export function generateWebhookSecret(): string {
    return crypto.randomBytes(32).toString("hex");
}
