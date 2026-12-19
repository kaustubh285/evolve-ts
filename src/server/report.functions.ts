import { createServerFn } from "@tanstack/react-start";
import env from "#/env";
import { buildReport } from "#/lib/report";
import { reportInput } from "#/lib/zod-schemas/report";
import { daysInRange } from "./check-in.db";
import { authMiddleware } from "./middleware";

/**
 * Evolve's report for a date range (R1), as JSON to download or copy and share with a
 * Claude chat by hand. Reads only; health and meal descriptions only when asked for.
 */
export const getReport = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(reportInput)
  .handler(async ({ data, context: { userId } }) => {
    const days = await daysInRange(userId, data.from, data.to);
    return buildReport(days, {
      ...data,
      timeZone: env.APP_TIMEZONE,
      generatedAt: new Date(),
    });
  });
