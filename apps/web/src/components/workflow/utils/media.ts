import { getServerBaseUrl } from "@/lib/env";
import { getAssetUrl } from "@/lib/server-api";

function imageToDataUrl(response: Response) {
  return response.blob().then(
    (blob) =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          typeof reader.result === "string"
            ? resolve(reader.result)
            : reject(new Error("无法读取参考图片"));
        reader.onerror = () => reject(new Error("无法读取参考图片"));
        reader.readAsDataURL(blob);
      }),
  );
}

export async function fetchAsset(accessToken: string, assetId: string) {
  const { url } = await getAssetUrl(accessToken, assetId);
  const response = await fetch(url, {
    ...(new URL(url, getServerBaseUrl()).origin ===
    new URL(getServerBaseUrl()).origin
      ? { headers: { Authorization: `Bearer ${accessToken}` } }
      : {}),
  });
  if (!response.ok) throw new Error("图片加载失败。");
  return response;
}

export async function loadAssetImage(accessToken: string, assetId: string) {
  return imageToDataUrl(await fetchAsset(accessToken, assetId));
}
