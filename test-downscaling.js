#!/usr/bin/env node

function roundTo64(value) {
  return Math.round(value / 64) * 64;
}

const MAX_TOTAL_PIXELS = 8294400; // 8.3 MP

function aspectRatioToDimensions(aspectRatio, baseSize = 1024) {
  const [wStr, hStr] = aspectRatio.split(":");
  const w = Number(wStr);
  const h = Number(hStr);
  if (!w || !h) return { width: baseSize, height: baseSize };

  const ratio = w / h;
  let width, height;

  if (ratio >= 1) {
    width = roundTo64(baseSize);
    height = roundTo64(baseSize / ratio);
  } else {
    width = roundTo64(baseSize * ratio);
    height = roundTo64(baseSize);
  }

  const totalPixels = width * height;
  if (totalPixels > MAX_TOTAL_PIXELS) {
    const scaleFactor = Math.sqrt(MAX_TOTAL_PIXELS / totalPixels);
    width = Math.floor((width * scaleFactor) / 64) * 64;
    height = Math.floor((height * scaleFactor) / 64) * 64;
    console.log(
      `⚠️  Downscaled: ${baseSize} ${aspectRatio} → ${width}x${height} (${(
        (width * height) /
        1000000
      ).toFixed(2)} MP)`
    );
  }

  return { width, height };
}

console.log("测试用例:");
console.log("");
console.log("1. ultra (3840) + 1:1");
const r1 = aspectRatioToDimensions("1:1", 3840);
console.log(
  `   结果: ${r1.width}x${r1.height} (${((r1.width * r1.height) / 1000000).toFixed(2)} MP)`
);
console.log("");
console.log("2. ultra (3840) + 16:9");
const r2 = aspectRatioToDimensions("16:9", 3840);
console.log(
  `   结果: ${r2.width}x${r2.height} (${((r2.width * r2.height) / 1000000).toFixed(2)} MP) ${r2.width * r2.height <= MAX_TOTAL_PIXELS ? "✅" : "❌"}`
);
console.log("");
console.log("3. hd (2048) + 1:1");
const r3 = aspectRatioToDimensions("1:1", 2048);
console.log(
  `   结果: ${r3.width}x${r3.height} (${((r3.width * r3.height) / 1000000).toFixed(2)} MP) ✅`
);
console.log("");
console.log("4. ultra (3840) + 9:16");
const r4 = aspectRatioToDimensions("9:16", 3840);
console.log(
  `   结果: ${r4.width}x${r4.height} (${((r4.width * r4.height) / 1000000).toFixed(2)} MP) ${r4.width * r4.height <= MAX_TOTAL_PIXELS ? "✅" : "❌"}`
);
