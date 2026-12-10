export interface ParsedDhakaTimestamp {
    ms: number;
    year: number;
    month: number;
    day: number;
    hour: number;
    hourKey: string;
    dateStr: string;
}
export interface ParsedYMD {
    year: number;
    month: number;
    day: number;
}
export declare function isPlainObject(v: unknown): v is Record<string, unknown>;
export declare function parseDhakaTimestamp(ts: string): ParsedDhakaTimestamp | null;
export declare function parseDateYMD(dateStr: string): ParsedYMD | null;
export declare function calendarDaysBetween(eventDate: {
    year: number;
    month: number;
    day: number;
}, firstSeen: {
    year: number;
    month: number;
    day: number;
}): number;
export declare function canonicalJson(value: unknown): string;
export declare function compareCodePoints(a: string, b: string): number;
