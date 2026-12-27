"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DocumentStateManager = void 0;
class DocumentStateManager {
    constructor() {
        this.timers = new Map();
        this.parsedRegions = new Map();
    }
    getParsedRegions(document, parse) {
        const key = document.uri.toString();
        const cached = this.parsedRegions.get(key);
        if (cached && cached.version === document.version) {
            return cached.regions;
        }
        const regions = parse();
        if (!document.isClosed) {
            this.parsedRegions.set(key, { version: document.version, regions });
        }
        return regions;
    }
    setParsedRegions(document, regions) {
        if (document.isClosed) {
            return;
        }
        this.parsedRegions.set(document.uri.toString(), {
            version: document.version,
            regions,
        });
    }
    deleteParsedRegions(uri) {
        this.parsedRegions.delete(uri);
    }
    schedule(uri, delayMs, callback) {
        this.cancelScheduled(uri);
        const timer = setTimeout(() => {
            this.timers.delete(uri);
            callback();
        }, Math.max(0, delayMs));
        this.timers.set(uri, timer);
    }
    cancelScheduled(uri) {
        const existing = this.timers.get(uri);
        if (existing !== undefined) {
            clearTimeout(existing);
            this.timers.delete(uri);
        }
    }
    closeDocument(uri, clearDiagnostics) {
        this.cancelScheduled(uri);
        this.parsedRegions.delete(uri);
        clearDiagnostics?.();
    }
    clearAll() {
        for (const timer of this.timers.values()) {
            clearTimeout(timer);
        }
        this.timers.clear();
        this.parsedRegions.clear();
    }
    get cacheSize() {
        return this.parsedRegions.size;
    }
    get pendingTimerCount() {
        return this.timers.size;
    }
}
exports.DocumentStateManager = DocumentStateManager;
//# sourceMappingURL=documentState.js.map