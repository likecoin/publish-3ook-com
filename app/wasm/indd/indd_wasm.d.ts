/* tslint:disable */
/* eslint-disable */

export class Conversion {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * The IDML package (a ZIP file).
     */
    get idml(): Uint8Array;
    /**
     * The IDML package (a ZIP file).
     */
    set idml(value: Uint8Array | number[]);
    warnings: string[];
}

export function convert(bytes: Uint8Array | number[], name: string): Conversion;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_conversion_free: (a: number, b: number) => void;
    readonly __wbg_get_conversion_idml: (a: number) => [number, number];
    readonly __wbg_get_conversion_warnings: (a: number) => [number, number];
    readonly __wbg_set_conversion_idml: (a: number, b: number, c: number) => void;
    readonly __wbg_set_conversion_warnings: (a: number, b: number, c: number) => void;
    readonly convert: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
