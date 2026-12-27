import { ParsedJsonLdRegion } from "./jsonld/parser";

export interface VersionedDocumentLike {
  readonly uri: { toString(): string };
  readonly version: number;
  readonly isClosed?: boolean;
}

interface CachedRegions {
  version: number;
  regions: ParsedJsonLdRegion[];
}

export class DocumentStateManager {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly parsedRegions = new Map<string, CachedRegions>();

  getParsedRegions(
    document: VersionedDocumentLike,
    parse: () => ParsedJsonLdRegion[],
  ): ParsedJsonLdRegion[] {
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

  setParsedRegions(document: VersionedDocumentLike, regions: ParsedJsonLdRegion[]): void {
    if (document.isClosed) {
      return;
    }
    this.parsedRegions.set(document.uri.toString(), {
      version: document.version,
      regions,
    });
  }

  deleteParsedRegions(uri: string): void {
    this.parsedRegions.delete(uri);
  }

  schedule(uri: string, delayMs: number, callback: () => void): void {
    this.cancelScheduled(uri);
    const timer = setTimeout(() => {
      this.timers.delete(uri);
      callback();
    }, Math.max(0, delayMs));
    this.timers.set(uri, timer);
  }

  cancelScheduled(uri: string): void {
    const existing = this.timers.get(uri);
    if (existing !== undefined) {
      clearTimeout(existing);
      this.timers.delete(uri);
    }
  }

  closeDocument(uri: string, clearDiagnostics?: () => void): void {
    this.cancelScheduled(uri);
    this.parsedRegions.delete(uri);
    clearDiagnostics?.();
  }

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.parsedRegions.clear();
  }

  get cacheSize(): number {
    return this.parsedRegions.size;
  }

  get pendingTimerCount(): number {
    return this.timers.size;
  }
}
