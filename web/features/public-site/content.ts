import defaults from "./defaults.json";
export type SiteContent = typeof defaults;
export type SiteDocument = { revision: number; content: SiteContent };
