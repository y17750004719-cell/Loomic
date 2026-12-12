export function parseModelListText(text: string): string[] {
  return text
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
}
