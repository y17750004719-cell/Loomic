import { z } from "zod";

const dataTypeSchema = z.enum(["image", "video", "text"]);
const connectionPortSchema = z.object({
  type: z.enum(["input", "output"]),
  dataType: dataTypeSchema,
});

export const elementConnectionSchema = z.object({
  id: z.string().min(1),
  fromElementId: z.string().min(1),
  toElementId: z.string().min(1),
  dataType: dataTypeSchema,
});
export const canvasConnectionSchema = elementConnectionSchema;

export type ConnectionPort = z.infer<typeof connectionPortSchema>;
export type ElementConnection = z.infer<typeof elementConnectionSchema>;
/** Canvas-level connection persisted in CanvasContent.connections. */
export type CanvasConnection = ElementConnection;
export type ConnectionCustomData = {
  connectionEnabled?: boolean;
  inputPort?: ConnectionPort;
  outputPort?: ConnectionPort;
};

export function mediaConnectionData(
  type: "image" | "video",
): ConnectionCustomData {
  return {
    connectionEnabled: true,
    inputPort: { type: "input", dataType: "image" },
    outputPort: { type: "output", dataType: type },
  };
}

export function getElementPorts(
  element: Record<string, unknown>,
): ConnectionCustomData {
  const data =
    element.customData && typeof element.customData === "object"
      ? (element.customData as Record<string, unknown>)
      : undefined;
  if (element.isDeleted || data?.connectionEnabled === false) return {};
  const mediaType =
    element.type === "image" || data?.type === "image-generator"
      ? "image"
      : data?.type === "video-generator"
        ? "video"
        : element.type === "embeddable" &&
            (data?.isVideo === true ||
              (typeof element.link === "string" &&
                /\.(mp4|webm|ogg|mov)(?:[?#]|$)/i.test(element.link)))
          ? "video"
          : undefined;
  const defaults = mediaType ? mediaConnectionData(mediaType) : {};
  if (!mediaType && data?.connectionEnabled !== true) return {};
  const ports: ConnectionCustomData = { connectionEnabled: true };
  for (const key of ["inputPort", "outputPort"] as const) {
    const parsed = connectionPortSchema.safeParse(data?.[key] ?? defaults[key]);
    if (
      parsed.success &&
      parsed.data.type === (key === "inputPort" ? "input" : "output")
    )
      ports[key] = parsed.data;
  }
  return ports;
}

export function getElementConnectionError(
  connection: ElementConnection,
  elements: readonly Record<string, unknown>[],
  connections: readonly ElementConnection[],
): string | null {
  if (connection.fromElementId === connection.toElementId)
    return "不能连接组件自身";
  const source = elements.find(
    (element) => element.id === connection.fromElementId,
  );
  const target = elements.find(
    (element) => element.id === connection.toElementId,
  );
  const output = source && getElementPorts(source).outputPort;
  const input = target && getElementPorts(target).inputPort;
  if (!output || !input) return "连接组件或端口不存在";
  if (
    output.dataType !== input.dataType ||
    output.dataType !== connection.dataType
  )
    return "连接数据类型不匹配";
  if (
    connections.some(
      (item) =>
        item.id === connection.id ||
        (item.fromElementId === connection.fromElementId &&
          item.toElementId === connection.toElementId),
    )
  )
    return "连接已存在";
  const next = new Map<string, string[]>();
  for (const item of connections) {
    const targets = next.get(item.fromElementId) ?? [];
    targets.push(item.toElementId);
    next.set(item.fromElementId, targets);
  }
  const pending = [connection.toElementId];
  const seen = new Set<string>();
  while (pending.length) {
    const id = pending.pop();
    if (!id || seen.has(id)) continue;
    if (id === connection.fromElementId) return "连接会产生循环依赖";
    seen.add(id);
    pending.push(...(next.get(id) ?? []));
  }
  return null;
}

export function getCanvasConnectionsError(
  elements: readonly Record<string, unknown>[],
  connections: readonly ElementConnection[],
): string | null {
  const accepted: ElementConnection[] = [];
  for (const connection of connections) {
    const error = getElementConnectionError(connection, elements, accepted);
    if (error) return error;
    accepted.push(connection);
  }
  return null;
}

// Legacy read path used once to migrate old element-level connections.
export function getCanvasConnections(
  elements: readonly Record<string, unknown>[],
): ElementConnection[] {
  const connections: ElementConnection[] = [];
  for (const element of elements) {
    const data = element.customData as Record<string, unknown> | undefined;
    if (element.isDeleted || !Array.isArray(data?.connections)) continue;
    for (const value of data.connections) {
      const parsed = elementConnectionSchema.safeParse(value);
      if (
        parsed.success &&
        parsed.data.fromElementId === element.id &&
        !getElementConnectionError(parsed.data, elements, connections)
      )
        connections.push(parsed.data);
    }
  }
  return connections;
}

/**
 * Keep legacy element metadata useful for one load while ensuring it cannot be
 * written back after the canvas-level migration.
 */
export function stripElementConnections(
  elements: readonly Record<string, unknown>[],
): Record<string, unknown>[] {
  return elements.map((element) => {
    if (!element.customData || typeof element.customData !== "object")
      return { ...element };
    const { connections: _connections, ...customData } =
      element.customData as Record<string, unknown>;
    if (Object.keys(customData).length > 0) return { ...element, customData };
    const { customData: _customData, ...withoutCustomData } = element;
    return withoutCustomData;
  });
}

/** Return valid top-level connections whose endpoints are still live. */
export function filterCanvasConnections(
  elements: readonly Record<string, unknown>[],
  connections: readonly ElementConnection[],
): ElementConnection[] {
  const accepted: ElementConnection[] = [];
  for (const connection of connections) {
    if (!getElementConnectionError(connection, elements, accepted))
      accepted.push(connection);
  }
  return accepted;
}
