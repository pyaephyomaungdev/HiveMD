import { Controller, Get, Query } from "@nestjs/common";
import { checkForUpdates } from "@hivemark/core";
import { Public } from "../auth/auth.guard.js";

const CURRENT_APP_VERSION = process.env.npm_package_version ?? "0.1.0";

@Controller("api/system")
export class SystemController {
  @Public()
  @Get("version")
  async getVersion(@Query("refresh") refresh?: string) {
    return checkForUpdates({
      currentVersion: CURRENT_APP_VERSION,
      packageName: process.env.HIVEMARK_NPM_PACKAGE ?? "hivemd",
      githubRepo: process.env.HIVEMARK_UPDATE_REPO,
      forceRefresh: refresh === "true",
    });
  }
}
