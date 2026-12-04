import { homedir } from 'node:os';

/** Replaced with a string literal at build time; see `spark-origin.ts`. */
declare const KW_UPLOADER_SPARK_ORIGIN: string;

/**
 * The only origins the uploader sends a token or a file list to. Baked in at build time rather than
 * read from the environment or a tool argument, so a prompt cannot redirect an expert's files.
 */
export const SPARK_ORIGINS = [KW_UPLOADER_SPARK_ORIGIN] as const;

const MEBIBYTE = 1024 * 1024;

export type UploadLimits = {
  readonly maxFiles: number;
  readonly maxFileBytes: number;
  readonly maxTotalBytes: number;
  readonly concurrency: number;
};

export const UPLOAD_LIMITS: UploadLimits = {
  maxFiles: 50,
  maxFileBytes: 20 * MEBIBYTE,
  maxTotalBytes: 100 * MEBIBYTE,
  concurrency: 4,
};

export type UploaderConfig = {
  readonly allowedOrigins: readonly string[];
  /** Tests run a plain-HTTP fake server on loopback; real use always requires https. */
  readonly requireHttps: boolean;
  readonly limits: UploadLimits;
  readonly home: string;
  readonly platform: NodeJS.Platform;
};

export const defaultConfig = (): UploaderConfig => ({
  allowedOrigins: SPARK_ORIGINS,
  requireHttps: true,
  limits: UPLOAD_LIMITS,
  home: homedir(),
  platform: process.platform,
});
