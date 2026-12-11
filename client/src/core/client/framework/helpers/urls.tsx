const urls = {
  admin: {
    moderate: "/admin/moderate",
    moderationPhases: "/admin/configure/moderation/phases",
    addExternalModerationPhase: "/admin/configure/moderation/phases/add",
    configureExternalModerationPhase: "/admin/configure/moderation/phases",
    webhooks: "/admin/configure/webhooks",
    addWebhookEndpoint: "/admin/configure/webhooks/add",
    configureWebhookEndpoint: "/admin/configure/webhooks/endpoint",
    configureModeration: "/admin/configure/moderation",
  },
  embed: {
    stream: "/embed/stream",
    auth: "/embed/auth",
    deleteAccount: "/embed/deleteAccount",
  },
};

/**
 * buildEmbedAuthURL includes the opener origin so `/embed/auth` can validate
 * it server-side and use it as the postMessage targetOrigin.
 */
export function buildEmbedAuthURL(
  rootURL: string,
  view: string | null | undefined,
  openerOrigin: string
) {
  const params = new URLSearchParams();
  if (view) {
    params.set("view", view);
  }
  params.set("origin", openerOrigin);
  return `${rootURL}${urls.embed.auth}?${params.toString()}`;
}

export default urls;
