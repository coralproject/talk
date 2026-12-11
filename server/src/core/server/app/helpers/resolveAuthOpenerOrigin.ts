import { Config } from "coral-server/config";
import { MongoContext } from "coral-server/data/context";
import { retrieveSiteByOrigin } from "coral-server/models/site";
import { Request } from "coral-server/types/express";

import { constructTenantURL, getOrigin } from "../url";
import getRequesterOrigin from "./getRequesterOrigin";

function isUsableOrigin(origin: string | null): origin is string {
  return Boolean(origin && origin !== "null" && /^https?:\/\//i.test(origin));
}

function coralDeploymentOrigins(req: Request, config: Config): string[] {
  const origins: string[] = [];
  const host = req.get("host");
  if (host) {
    const requestOrigin = getOrigin(`${req.protocol}://${host}`);
    if (isUsableOrigin(requestOrigin)) {
      origins.push(requestOrigin);
    }
  }

  const tenant = req.coral.tenant;
  if (tenant) {
    const tenantOrigin = getOrigin(constructTenantURL(config, tenant));
    if (isUsableOrigin(tenantOrigin)) {
      origins.push(tenantOrigin);
    }
  }

  return origins;
}

function candidateFromRequest(req: Request): string | null {
  const raw = req.query.origin;
  if (typeof raw === "string" && raw.length > 0) {
    return getOrigin(raw);
  }
  return getRequesterOrigin(req);
}

/**
 * resolveAuthOpenerOrigin returns a postMessage targetOrigin for `/embed/auth`
 * only when the claimed opener origin is this Coral deployment or an exact
 * allowedOrigins entry for a site on the tenant.
 */
export async function resolveAuthOpenerOrigin(
  req: Request,
  mongo: MongoContext,
  config: Config
): Promise<string | undefined> {
  const tenant = req.coral.tenant;
  if (!tenant) {
    return undefined;
  }

  const candidate = candidateFromRequest(req);
  if (!isUsableOrigin(candidate)) {
    return undefined;
  }

  if (coralDeploymentOrigins(req, config).includes(candidate)) {
    return candidate;
  }

  const site = await retrieveSiteByOrigin(mongo, tenant.id, candidate);
  if (site) {
    return candidate;
  }

  return undefined;
}
