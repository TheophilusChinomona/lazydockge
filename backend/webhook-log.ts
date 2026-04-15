export interface DeliveryRecord {
    timestamp: number;
    sourceIP: string;
    signatureValid: boolean;
    ref: string;
    deployed: boolean;
    duration: number;
    error?: string;
}

const MAX_RECORDS = 10;

/**
 * In-memory ring buffer for webhook delivery history.
 * Lost on Dockge restart. Cleared on stack delete.
 */
class WebhookLog {
    private log: Map<string, DeliveryRecord[]> = new Map();

    /**
     * Add a delivery record for a stack.
     * Pushes to front, truncates at MAX_RECORDS.
     */
    addRecord(stackName: string, record: DeliveryRecord): void {
        if (!this.log.has(stackName)) {
            this.log.set(stackName, []);
        }
        const records = this.log.get(stackName)!;
        records.unshift(record);
        if (records.length > MAX_RECORDS) {
            records.length = MAX_RECORDS;
        }
    }

    /**
     * Get the last N delivery records for a stack.
     */
    getRecords(stackName: string): DeliveryRecord[] {
        return this.log.get(stackName) ?? [];
    }

    /**
     * Clear records for a stack (called on stack delete).
     */
    clearStack(stackName: string): void {
        this.log.delete(stackName);
    }
}

export const webhookLog = new WebhookLog();
