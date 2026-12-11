import { AppOptions } from "coral-server/app";
import { RequestLimiter } from "coral-server/app/request/limiter";
import { UserForbiddenError } from "coral-server/errors";
import { retrieveDSAReport } from "coral-server/models/dsaReport";
import { canModerateUnscoped } from "coral-server/models/user/helpers";
import { sendReportDownload } from "coral-server/services/dsaReports";
import { RequestHandler, TenantCoralRequest } from "coral-server/types/express";

type AdminDownloadOptions = Pick<
  AppOptions,
  "mongo" | "i18n" | "redis" | "config"
>;

export const reportDownloadHandler = ({
  mongo,
  i18n,
  redis,
  config,
}: AdminDownloadOptions): RequestHandler<TenantCoralRequest> => {
  const ipLimiter = new RequestLimiter({
    redis,
    ttl: "10m",
    max: 10,
    prefix: "ip",
    config,
  });
  return async (req, res, next) => {
    try {
      if (!req.user || !canModerateUnscoped(req.user)) {
        return next(
          new UserForbiddenError(
            "user cannot access unscoped resource as they are scoped",
            req.originalUrl,
            req.method,
            req.user?.id,
            undefined,
            undefined,
            true
          )
        );
      }

      // Rate limit based on the IP address and user agent.
      await ipLimiter.test(req, req.ip);

      const { tenant, now } = req.coral;
      const { reportID }: { reportID: string } = req.query;

      const report = await retrieveDSAReport(mongo, tenant.id, reportID);

      if (!report) {
        return res.sendStatus(400);
      }

      await sendReportDownload(res, mongo, i18n, tenant, report, now);
    } catch (err) {
      return next(err);
    }
  };
};
