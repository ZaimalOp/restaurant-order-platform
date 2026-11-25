/**
 * The browser client takes its types from the server's operation registry. The registry type is supplied
 * by declaration merging in src/app/api/_ops/client-types.ts, so core never imports the app layer.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled in by declaration merging
export interface StaffRegistry {}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled in by declaration merging
export interface PlatformRegistry {}

export type PlatformOpName = keyof PlatformRegistry & string;
type POpOf<K extends PlatformOpName> = PlatformRegistry[K];
export type PlatformInput<K extends PlatformOpName> = POpOf<K> extends { input: { _zod: { input: infer I } } } ? I : never;
export type PlatformOutput<K extends PlatformOpName> = POpOf<K> extends { run: (...a: never[]) => Promise<infer O> } ? O : never;

export type StaffOpName = keyof StaffRegistry & string;
type OpOf<K extends StaffOpName> = StaffRegistry[K];
export type StaffInput<K extends StaffOpName> = OpOf<K> extends { input: { _zod: { input: infer I } } } ? I : never;
export type StaffOutput<K extends StaffOpName> = OpOf<K> extends { run: (...a: never[]) => Promise<infer O> } ? O : never;
