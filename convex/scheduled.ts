import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

export const radarAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const b of await ctx.db.query("businesses").collect()) await ctx.scheduler.runAfter(0, internal.radar.run, { businessId: b._id });
  },
});

export const weeklyAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const b of await ctx.db.query("businesses").collect()) {
      await ctx.scheduler.runAfter(0, internal.maya.cycle, { businessId: b._id, withPost: true });
      await ctx.scheduler.runAfter(10 * 60 * 1000, internal.reports.sendWeekly, { businessId: b._id });
    }
  },
});
