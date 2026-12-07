import {
  EmbedBootstrapConfig as EBC,
  ReporterConfig as RC,
  SentryReporterConfig as SRC,
  StaticConfig as SC,
} from "coral-config/config";

export interface SentryReporterConfig extends SRC {}

export type ReporterConfig = RC;

export interface StaticConfig extends SC {
  /**
   * authOpenerOrigin is the server-validated origin of the window that opened
   * `/embed/auth`. See coral-config StaticConfig for the full description.
   */
  authOpenerOrigin?: string;
}

export interface EmbedBootstrapConfig extends EBC {}
