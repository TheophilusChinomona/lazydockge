import { DockgeServer } from "../dockge-server";
import { Router } from "../router";
import express, { Express, Router as ExpressRouter, Request, Response } from "express";
import crypto from "crypto";
import { log } from "../log";
import { loadMetadata } from "../stack-metadata";
import { webhookLog, DeliveryRecord } from "../webhook-log";
import { Stack } from "../stack";
import childProcessAsync from "promisify-child-process";

export class WebhookRouter extends Router {

    create(app: Express, server: DockgeServer): ExpressRouter {
        const router = express.Router();

        // Use raw body parser for HMAC verification
        router.use("/webhook", express.raw({ type: "application/json" }));

        router.post("/webhook/git/:stackName", async (req: Request, res: Response) => {
            const startTime = Date.now();
            const stackName = req.params.stackName;
            const sourceIP = req.socket.remoteAddress ?? "unknown";

            try {
                // 1. Load metadata
                const stackDir = server.stacksDir + "/" + stackName;
                const metadata = loadMetadata(stackDir);

                if (metadata.source !== "git" || !metadata.git) {
                    res.status(404).json({ error: "Stack not found or not git-backed" });
                    return;
                }

                // 2. Verify HMAC signature
                const signatureHeader = req.headers["x-hub-signature-256"] as string | undefined;
                if (!signatureHeader) {
                    res.status(401).json({ error: "Missing X-Hub-Signature-256 header" });
                    return;
                }

                const secret = metadata.git.webhookSecret;
                const body = req.body as Buffer;
                const expectedSig = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");

                let signatureValid = false;
                try {
                    const sigBuffer = Buffer.from(signatureHeader);
                    const expectedBuffer = Buffer.from(expectedSig);
                    if (sigBuffer.length === expectedBuffer.length) {
                        signatureValid = crypto.timingSafeEqual(sigBuffer, expectedBuffer);
                    }
                } catch {
                    signatureValid = false;
                }

                if (!signatureValid) {
                    const record: DeliveryRecord = {
                        timestamp: Date.now(),
                        sourceIP,
                        signatureValid: false,
                        ref: "",
                        deployed: false,
                        duration: Date.now() - startTime,
                        error: "Invalid signature",
                    };
                    webhookLog.addRecord(stackName, record);
                    res.status(401).json({ error: "Invalid signature" });
                    return;
                }

                // 3. Parse body and check ref
                let payload;
                try {
                    payload = JSON.parse(body.toString("utf-8"));
                } catch {
                    const record: DeliveryRecord = {
                        timestamp: Date.now(),
                        sourceIP,
                        signatureValid: true,
                        ref: "",
                        deployed: false,
                        duration: Date.now() - startTime,
                        error: "Invalid JSON payload",
                    };
                    webhookLog.addRecord(stackName, record);
                    res.status(400).json({ error: "Invalid JSON payload" });
                    return;
                }

                const ref = payload.ref ?? "";
                const expectedRef = "refs/heads/" + metadata.git.branch;

                if (ref !== expectedRef) {
                    const record: DeliveryRecord = {
                        timestamp: Date.now(),
                        sourceIP,
                        signatureValid: true,
                        ref,
                        deployed: false,
                        duration: Date.now() - startTime,
                    };
                    webhookLog.addRecord(stackName, record);
                    res.status(200).json({ status: "ignored",
                        reason: "ref mismatch" });
                    return;
                }

                // Ignore branch deletion events
                if (payload.deleted === true) {
                    const record: DeliveryRecord = {
                        timestamp: Date.now(),
                        sourceIP,
                        signatureValid: true,
                        ref,
                        deployed: false,
                        duration: Date.now() - startTime,
                    };
                    webhookLog.addRecord(stackName, record);
                    res.status(200).json({ status: "ignored",
                        reason: "branch deletion" });
                    return;
                }

                // 4. Git fetch and reset
                const branch = metadata.git.branch;
                log.info("webhook", `Webhook triggered for stack "${stackName}", fetching ${branch}`);

                const fetchResult = await childProcessAsync.spawn("git", [ "fetch", "origin" ], {
                    cwd: stackDir,
                    encoding: "utf-8",
                });
                if (fetchResult.stderr) {
                    log.debug("webhook", `git fetch stderr: ${fetchResult.stderr}`);
                }

                const resetResult = await childProcessAsync.spawn("git", [ "reset", "--hard", `origin/${branch}` ], {
                    cwd: stackDir,
                    encoding: "utf-8",
                });
                if (resetResult.stderr) {
                    log.debug("webhook", `git reset stderr: ${resetResult.stderr}`);
                }

                // 5. Deploy using existing Stack.deploy()
                const stack = await Stack.getStack(server, stackName);
                // Terminal.exec accepts undefined socket for headless operations
                await stack.deploy(undefined as unknown as import("../util-server").DockgeSocket);
                server.sendStackList();

                // Get the latest commit SHA
                const commitResult = await childProcessAsync.spawn("git", [ "rev-parse", "HEAD" ], {
                    cwd: stackDir,
                    encoding: "utf-8",
                });
                const commit = commitResult.stdout?.toString().trim() ?? "unknown";

                const record: DeliveryRecord = {
                    timestamp: Date.now(),
                    sourceIP,
                    signatureValid: true,
                    ref,
                    deployed: true,
                    duration: Date.now() - startTime,
                };
                webhookLog.addRecord(stackName, record);

                log.info("webhook", `Stack "${stackName}" redeployed to commit ${commit}`);
                res.status(200).json({ status: "redeployed",
                    commit });
            } catch (e: unknown) {
                const message = e instanceof Error ? e.message : String(e);
                log.error("webhook", `Webhook error for stack "${stackName}": ${message}`);

                const record: DeliveryRecord = {
                    timestamp: Date.now(),
                    sourceIP,
                    signatureValid: true,
                    ref: "",
                    deployed: false,
                    duration: Date.now() - startTime,
                    error: message,
                };
                webhookLog.addRecord(stackName, record);

                res.status(500).json({ error: message });
            }
        });

        return router;
    }
}
