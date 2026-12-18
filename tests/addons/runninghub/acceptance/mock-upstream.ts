import assert from "node:assert/strict";
import { createRequire } from "node:module";
const sharp = createRequire(
  new URL("../../../../apps/server/package.json", import.meta.url),
)("sharp");
import { exampleApp } from "./example-app.js";

const fetchReal = globalThis.fetch;
const image = sharp({
  create: { width: 128, height: 128, channels: 3, background: "skyblue" },
})
  .png()
  .toBuffer();
const reply = (data: unknown) => Response.json({ code: 0, data });
const taskId = "1980237776367083521";
const appTaskId = "1980237776367083522";
let cancelRejectedAt = 0;

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== "https://www.runninghub.cn") return fetchReal(input, init);
  switch (url.pathname) {
    case "/fixture-result.png":
      return new Response(new Uint8Array(await image));
    case "/uc/openapi/accountStatus":
      return reply(null);
    case "/api/webapp/apiCallDemo":
      return reply({
        ...exampleApp,
        nodeInfoList: exampleApp.nodeInfoList.filter((f) => f.nodeId !== "40"),
      });
    case "/api/openapi/getJsonApiFormat":
      return reply({
        prompt: JSON.stringify({
          "39": { class_type: "LoadImage", inputs: { image: "example.png" } },
          "52": {
            class_type: "CLIPTextEncode",
            inputs: { text: "A blue sky" },
          },
        }),
      });
    case "/openapi/v2/media/upload/binary":
      return reply({
        fileName: "openapi/fixture.png",
        download_url: "https://www.runninghub.cn/fixture-result.png",
      });
    case "/task/openapi/create":
    case "/task/openapi/ai-app/run": {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.webappId ?? body.workflowId, "1937084629516193794");
      assert.equal(
        body.nodeInfoList.find(
          (f: { fieldName: string }) => f.fieldName === "image",
        )?.fieldValue,
        "openapi/fixture.png",
      );
      if (body.webappId) cancelRejectedAt = 0;
      return reply({
        taskId: body.webappId ? appTaskId : taskId,
        taskStatus: "RUNNING",
      });
    }
    case "/task/openapi/cancel":
      assert.equal(JSON.parse(String(init?.body)).taskId, appTaskId);
      cancelRejectedAt = Date.now();
      return Response.json({ code: 817, data: null });
    case "/openapi/v2/query": {
      const requestedId = JSON.parse(String(init?.body)).taskId;
      assert([taskId, appTaskId].includes(requestedId));
      if (
        requestedId === appTaskId &&
        Date.now() - (cancelRejectedAt || Date.now()) < 12000
      )
        return Response.json({ status: "RUNNING", results: null });
      return Response.json({
        status: "SUCCESS",
        results: [
          {
            url: "https://www.runninghub.cn/fixture-result.png",
            outputType: "png",
          },
        ],
      });
    }
    default:
      return new Response(null, { status: 501 });
  }
};
