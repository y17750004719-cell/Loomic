export type InputMention = {
  /** "image" = reference image to attach; "tool" = model/tool selector (informational only) */
  type: "image" | "tool";
  /** Display name shown in the @mention capsule */
  name: string;
  /** Image URL (thumbnail for images, icon for tools) */
  imgSrc: string;
};

export type HomeExampleCard = {
  title: string;
  prompt: string;
  /** Images shown on the preview card (generated output images, display only) */
  previewImages: string[];
  /** @mention items from the original Lovart input (images = actual inputs, tools = informational) */
  inputMentions: InputMention[];
};

export type HomeExampleCategory = {
  key: string;
  label: string;
  dataType: string;
  accent?: "special";
  examples: HomeExampleCard[];
};

export type HomeExampleSelection = {
  categoryKey: string;
  categoryLabel: string;
  title: string;
  prompt: string;
  previewImages: string[];
  inputMentions: InputMention[];
};
