import yaml from "yaml";

export interface TraefikInput {
    enabled: boolean;
    subdomain: string;
    service: string;
    port: number;
    baseDomainOverride?: string | null;
}

/**
 * Pure function: generate a compose.override.yaml string with Traefik labels.
 * Router/service name includes the stack name to avoid collisions.
 * Uses the 'web' entrypoint only (HTTP) — TLS is terminated at cloudflared.
 */
export function generateOverrideCompose(
    stackName: string,
    config: TraefikInput,
    resolvedBaseDomain: string,
): string {
    if (!config.enabled) {
        return "";
    }
    if (!config.subdomain || !config.service || !config.port || !resolvedBaseDomain) {
        return "";
    }

    const hostname = `${config.subdomain}.${resolvedBaseDomain}`;
    const routerPrefix = `${stackName}-${config.service}`;

    const override = {
        services: {
            [config.service]: {
                networks: [ "traefik-public" ],
                labels: {
                    "traefik.enable": "true",
                    "traefik.docker.network": "traefik-public",
                    [`traefik.http.routers.${routerPrefix}.rule`]: `Host(\`${hostname}\`)`,
                    [`traefik.http.routers.${routerPrefix}.entrypoints`]: "web",
                    [`traefik.http.services.${routerPrefix}.loadbalancer.server.port`]: String(config.port),
                },
            },
        },
        networks: {
            "traefik-public": {
                external: true,
            },
        },
    };

    return yaml.stringify(override);
}
