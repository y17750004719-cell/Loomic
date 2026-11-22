// Public Flux Kontext example, with synthetic defaults and labels for verification.
export const exampleApp = {
  webappName: "Flux Kontext 单图模式",
  statisticsInfo: { useCount: "23" },
  apiCallDemo: "此字段不得返回",
  nodeInfoList: [
    {
      nodeId: "39",
      fieldName: "image",
      fieldType: "IMAGE",
      fieldValue: "vendor-example.png",
      description: "上传图像",
    },
    {
      nodeId: "40",
      fieldName: "image",
      fieldType: "IMAGE",
      description: "参考图像",
    },
    {
      nodeId: "52",
      fieldName: "prompt",
      fieldType: "STRING",
      fieldValue: "A blue sky",
      fieldData: '["STRING",{"default":"","multiline":true}]',
      description: "编辑指令",
    },
    {
      nodeId: "37",
      fieldName: "model",
      fieldType: "LIST",
      fieldValue: "pro",
      fieldData:
        '[{"name":"Pro","index":"pro"},{"name":"Max","index":"max"},{"default":"pro"}]',
      description: "模型",
    },
    {
      nodeId: "37",
      fieldName: "aspect_ratio",
      fieldType: "LIST",
      fieldValue: "1:1",
      fieldData:
        '[{"name":"方形","index":"1:1"},{"name":"横屏","index":"16:9"}]',
      description: "输出比例",
    },
    {
      nodeId: "53",
      fieldName: "steps",
      fieldType: "INT",
      fieldValue: "4",
      fieldData: '["INT",{"min":2,"max":10,"step":2}]',
      description: "步数",
    },
    {
      nodeId: "53",
      fieldName: "enabled",
      fieldType: "BOOLEAN",
      fieldValue: "false",
      description: "启用",
    },
  ],
};

// H3image public field, without the other application data.
export const h3imageRatios = [
  "1:1 (Square)",
  "2:3 (Portrait Photo)",
  "3:2 (Photo)",
  "3:4 (Portrait Standard)",
  "4:3 (Standard)",
  "9:16 (Portrait Widescreen)",
  "16:9 (Widescreen)",
  "21:9 (Ultrawide)",
] as const;
export const h3imageRatioField = {
  nodeId: "213",
  fieldName: "aspect_ratio",
  fieldType: "LIST",
  description: "分辨率选择",
  fieldValue: h3imageRatios[5],
  fieldData: JSON.stringify([
    "COMBO",
    {
      default: h3imageRatios[0],
      options: h3imageRatios,
      tooltip: "The aspect ratio for the output dimensions.",
      multiselect: false,
    },
  ]),
};
