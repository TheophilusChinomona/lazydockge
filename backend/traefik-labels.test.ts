import { describe, it, expect } from "vitest";
import { generateOverrideCompose } from "./traefik-labels";

describe("traefik-labels", () => {
    it("happy path: generates correct override YAML", () => {
        const result = generateOverrideCompose("mystack", {
            enabled: true,
            subdomain: "app",
            service: "web",
            port: 8080,
        }, "example.com");

        expect(result).toContain("traefik.enable: \"true\"");
        expect(result).toContain("traefik.docker.network: traefik-public");
        expect(result).toContain("Host(`app.example.com`)");
        expect(result).toContain("entrypoints: web");
        expect(result).toContain("loadbalancer.server.port: \"8080\"");
        expect(result).toContain("traefik-public:");
        expect(result).toContain("external: true");
    });

    it("custom port: uses the specified port in the label", () => {
        const result = generateOverrideCompose("mystack", {
            enabled: true,
            subdomain: "api",
            service: "backend",
            port: 3000,
        }, "example.com");

        expect(result).toContain('loadbalancer.server.port: "3000"');
    });

    it("special characters in stack name: sanitizes in router name", () => {
        const result = generateOverrideCompose("my-stack_v2", {
            enabled: true,
            subdomain: "app",
            service: "web",
            port: 80,
        }, "example.com");

        expect(result).toContain("my-stack_v2-web");
    });

    it("missing base domain: returns empty string", () => {
        const result = generateOverrideCompose("mystack", {
            enabled: true,
            subdomain: "app",
            service: "web",
            port: 80,
        }, "");

        expect(result).toBe("");
    });

    it("service with dash: uses correct YAML key", () => {
        const result = generateOverrideCompose("my-stack", {
            enabled: true,
            subdomain: "app",
            service: "my-service",
            port: 80,
        }, "example.com");

        expect(result).toContain("my-service:");
        expect(result).toContain("my-stack-my-service");
    });

    it("disabled: returns empty string", () => {
        const result = generateOverrideCompose("mystack", {
            enabled: false,
            subdomain: "app",
            service: "web",
            port: 80,
        }, "example.com");

        expect(result).toBe("");
    });

    it("missing subdomain: returns empty string", () => {
        const result = generateOverrideCompose("mystack", {
            enabled: true,
            subdomain: "",
            service: "web",
            port: 80,
        }, "example.com");

        expect(result).toBe("");
    });
});
