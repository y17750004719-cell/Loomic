import { plugin } from "../addon.js";
import { SettingsForm } from "./settings.js";

import { imageActions } from "./image-action.js";

export const providerPlugin = { ...plugin, SettingsForm, imageActions };
export { SettingsForm };
