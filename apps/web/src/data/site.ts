export const INSTALL_COMMAND = "npx -y hivemd@latest init";
export const IS_DEMO_SITE = import.meta.env.VITE_DEMO_SITE === "true";
export const WORKSPACE_LABEL = IS_DEMO_SITE ? "Try Demo" : "Open Dashboard";
