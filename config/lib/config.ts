import { LanguageCode } from "./i18n/locales";

/**
 * SentryReporterConfig is the ReporterConfig for the Sentry service.
 */
export interface SentryReporterConfig {
  name: "sentry";

  /**
   * dsn is the string representing this particular integration.
   */
  dsn: string;
}

export type ReporterConfig = SentryReporterConfig;

/**
 * StaticConfig is the configuration provided to the client javascript via a
 * JSON blob on the HTML of the embedding page.
 */
export interface StaticConfig {
  /**
   * staticURI is prepended to the static url's that are included on the static
   * pages.
   */
  staticURI: string;

  /**
   * tenantDomain is the domain of the currently requested tenant.
   */
  tenantDomain?: string;

  /**
   * reporter stores the reporter configuration for the current reporter
   * available.
   */
  reporter?: ReporterConfig;

  /**
   * graphQLSubscriptionURI is the endpoint that should be used when trying to
   * execute subscription GraphQL requests. If an empty string, the default
   * should be used that's based on the iFrame location.
   */
  graphQLSubscriptionURI: string;

  /**
   * featureFlags are all the feature flags currently enabled on the tenant.
   */
  featureFlags: string[];

  /**
   * flattenReplies is whether or not flattenReplies is enabled on the tenant.
   */
  flattenReplies: boolean;

  /**
   * forceAdminLocalAuth is whether local authentication is always available
   * for this Coral deployment. This is useful for ensuring that Coral service
   * teams can access the admin with their Coral local authentication.
   */
  forceAdminLocalAuth: boolean;

  /**
   * archivingEnabled will be true when the deployment has set a valid MongoDB
   * URI for MONGODB_ARCHIVE_URI.
   */
  archivingEnabled: boolean;

  /**
   * autoArchiveOlderThanMs is the time in milliseconds that a story will
   * be kept before being auto-archived.
   */
  autoArchiveOlderThanMs: number;

  /**
   * dsaFeaturesEnabled is true when the DSA European Union features for content
   * moderation and illegal reporting are enabled on the tenant.
   */
  dsaFeaturesEnabled?: boolean;

  /**
   * notificationsPollRate determines the polling rate at which the client checks
   * for notifications updates (milliseconds).
   */
  notificationsPollRate: number;

  /**
   * authOpenerOrigin is the server-validated origin of the window that opened
   * `/embed/auth`. The auth bundle uses it as the postMessage targetOrigin when
   * returning an access token. It is only set when the candidate origin is the
   * Coral tenant origin or an exact site allowedOrigins entry.
   */
  authOpenerOrigin?: string;
}

export interface EmbedBootstrapConfig {
  locale: LanguageCode;
  assets: {
    js: {
      src: string;
    }[];
    css: {
      src: string;
    }[];
  };
  customFontsCSSURL: string | undefined;
  customCSSURL: string | undefined;
  defaultFontsCSSURL: string | undefined;
  disableDefaultFonts: boolean;
  staticConfig: StaticConfig;
}
