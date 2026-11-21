import { plugin } from "../addon.js";
import { SettingsForm } from "./settings.js";

export const providerPlugin = { ...plugin, SettingsForm };
export { SettingsForm };
