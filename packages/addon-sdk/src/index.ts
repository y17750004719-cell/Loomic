export type * from "./media-types.js";

/** Build-time contracts only. Provider capability schemas belong to each add-on. */
export interface AddonManifest {
  id: string;
  displayName: string;
  version: string;
  apiVersion: 1;
  extensions: readonly ("provider" | "node")[];
}
export interface ProtocolDescriptor {
  protocol: string;
  requiresModels: boolean;
  capabilities: readonly ("chat" | "image" | "video" | "workflow")[];
}
export type ImageActionKind =
  | "cutout"
  | "erase"
  | "repaint"
  | "expand"
  | "upscale"
  | "decompose";
export type ImageActionParamValue = string | number | boolean;
export type ImageActionParams = Record<string, ImageActionParamValue>;
export interface ImageActionParamsFormProps {
  values: ImageActionParams;
  disabled: boolean;
  onChange(values: ImageActionParams): void;
}
export interface PreparedImageActionParamsPanel<ParamsForm = unknown> {
  initialValues: ImageActionParams;
  Form: ParamsForm;
  validate(values: ImageActionParams): string | undefined;
}
export type ImageExpandPadding = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};
export type ImageActionSource = { type: string } & Record<string, unknown>;
export interface ImageActionDescriptor {
  sourceType: string;
  jobType: string;
  idempotencyField: string;
}
export interface ImageActionSettingsProps<Element> {
  action: ImageActionKind;
  token: string;
  variant: string | undefined;
  setVariant(variant: string): void;
  saved: ImageActionSource | undefined;
  onSave(source: ImageActionSource): void;
  Save(props: { disabled: boolean; onClick(): void }): Element;
}
export interface ImageActionAdapter<Form, Selection, ParamsForm = unknown>
  extends ImageActionDescriptor {
  variants: readonly { value: string; label: string }[];
  Settings: Form;
  prepare(
    token: string,
    kind: ImageActionKind,
    source: ImageActionSource,
  ): Promise<{
    label: string;
    createMask?(selection: Selection): Selection;
    submit(input: {
      projectId: string;
      canvasId: string;
      nodeId: string;
      imageAssetId: string;
      maskAssetId?: string | undefined;
      expand?: ImageExpandPadding | undefined;
      params?: ImageActionParams | undefined;
      note?: string | undefined;
      idempotencyKey: string;
    }): Promise<string>;
    paramsPanel?: PreparedImageActionParamsPanel<ParamsForm> | undefined;
  }>;
  result(job: {
    status: string;
    result?: Record<string, unknown> | null | undefined;
  }):
    | {
        assetId: string;
        width: number;
        height: number;
      }
    | undefined;
}
export interface ImageRegion {
  original: string;
  marked: string;
  selection: Uint8Array;
  width: number;
  height: number;
}
export interface AddonConnection {
  providerId: string;
  connectionId: string;
  protocol: string;
  baseUrl: string;
  capabilities: readonly ("chat" | "image" | "video" | "workflow")[];
  models: readonly string[];
  enabled: boolean;
  apiKey?: string;
  proxy?:
    | {
        mode: "inherit" | "direct" | "custom";
        url?: string | undefined;
        hasAuth?: boolean | undefined;
        displayUrl?: string | undefined;
        clearAuth?: boolean | undefined;
      }
    | undefined;
  fetchImpl?: typeof fetch | undefined;
}
export type ThinkingEffort =
  | "default"
  | "off"
  | "on"
  | "low"
  | "medium"
  | "high"
  | "xhigh";
export type ThinkingControlMode = "none" | "toggle" | "levels";

export interface ChatModelThinkingCapability {
  supported: boolean;
  mode: ThinkingControlMode;
  efforts: readonly ThinkingEffort[];
  defaultEffort: "default";
}

export interface AddonChatModelCreateOptions {
  apiKey: string;
  modelName: string;
  maxTokens: number;
  maxRetries?: number | undefined;
  thinkingEffort?: ThinkingEffort | undefined;
  fetchImpl?: typeof fetch | undefined;
}

export interface ProviderPlugin {
  manifest: AddonManifest;
  settingsRequires?: "addon-request";
  protocols?: readonly ProtocolDescriptor[];
  nodes?: readonly NodeDescriptor[];
  imageAction?: ImageActionDescriptor;
  connections: readonly Omit<
    AddonConnection,
    "models" | "enabled" | "apiKey"
  >[];
  ownsConnection(
    connection: Pick<AddonConnection, "providerId" | "connectionId">,
  ): boolean;
  classifyModel?(model: string): "chat" | "image" | "video";
  testConnection?(
    connection: AddonConnection,
    signal: AbortSignal,
  ): Promise<void>;
  createChatModel?(options: AddonChatModelCreateOptions): unknown;
  getChatModelThinkingCapability?(
    model: string,
  ): ChatModelThinkingCapability | undefined;
}
/** Node extensions are a separate contract; a provider never registers canvas components. */
export interface NodePlugin<TComponent> {
  manifest: AddonManifest;
  type: string;
  component: TComponent;
  menuLabel: string;
  menuIconSrc?: string;
  initialData(): { label: string };
  descriptor?: NodeDescriptor;
  /** Wrap this component in the host frame and supply a canvasUi prop. */
  canvasFrame?: true | "generation";
  canvasExtension?: CanvasExtension;
  isEnabled?(context: unknown): boolean;
}
export interface CanvasNodeUi<Content, Element> {
  /** Place rows in normal flow under the frame, without a positioned wrapper. */
  InputRow(props: {
    portId: string;
    label: string;
    children: Content;
  }): Element;
  ImageOutputPort(props: { connectable: boolean; label: string }): Element;
  Generation(props: CanvasGenerationProps<Content>): Element;
}
export interface CanvasGenerationProps<Content> {
  imageInputs: readonly {
    portId: string;
    label: string;
    imageUrl?: string | undefined;
    disabled?: boolean;
    /** Omit to use the canvas reference image menu. */
    content?: Content;
  }[];
  textInputs?: readonly {
    id: string;
    label: string;
    value: string;
    placeholder?: string;
    disabled?: boolean;
    change(value: string): void;
  }[];
  options: Content;
  selection?: {
    label: string;
    value?: string | undefined;
    disabled?: boolean;
    items: readonly { value: string; label: string }[];
    change(value: string): void;
  };
  notice?: Content;
  canRun: boolean;
  run(): void;
  cancel?: (() => void) | undefined;
  imageOutput?: boolean;
}
export interface NodePortSpec {
  input: string;
  kind: "image" | "text" | "any";
  required: boolean;
}
export interface NodeDescriptor {
  type: string;
  jobType?: string;
  produces?: "image" | "video" | "both" | "none";
  ports?: readonly NodePortSpec[];
  getPorts?: (node: {
    type: string;
    data?: Record<string, unknown>;
  }) => readonly NodePortSpec[];
  dynamicInputs?: boolean;
  maxInputs?: number;
  runtimeFields?: readonly string[];
  pendingField?: string;
  idempotencyField?: string;
}
export interface JobPolicy {
  queue: string;
  incrementAttempt: boolean;
  heartbeatSeconds?: number;
  visibilityTimeoutSeconds?: number;
  retrySignal?: { code: string; defaultDelaySeconds: number };
  /** Provider-dependent acknowledgement requires a capability recorded on submission. */
  cancel: "immediate" | "remote-ack" | "provider-remote-ack";
  failureMode: "fail" | "retry";
}
export interface CanvasHost<Node = unknown, Job = unknown, Edge = unknown> {
  accessToken: string;
  canvas: { id: string; projectId: string };
  nodesRef: { current: Node[] };
  edgesRef: { current: Edge[] };
  setEdges(update: (edges: Edge[]) => Edge[]): void;
  updateNodeData(nodeId: string, patch: Record<string, unknown>): void;
  cancelJob(jobId: string): Promise<void>;
  availableImages: {
    assetId: string;
    label: string;
    imageUrl?: string | undefined;
  }[];
  runNode(nodeId: string): void | Promise<void>;
  selectOutput(nodeId: string, outputId: string): void;
  persistNow(): Promise<void>;
  sanitizeErrorMessage(error: unknown, fallback: string): string;
  resolveIncomingValues(
    nodeId: string,
    allowMissing?: boolean,
  ): Record<string, string>;
}
export interface CanvasExtension<Node = unknown, Job = unknown> {
  useCanvasContext?(host: CanvasHost<Node, Job>): unknown;
  runNode?(host: CanvasHost<Node, Job>, node: Node): Promise<void>;
  settleJob?(
    host: CanvasHost<Node, Job>,
    nodeId: string,
    job: Job,
    terminal: boolean,
  ): Promise<boolean>;
  hasPendingRun?(node: Node): boolean;
}
export function defineProviderPlugin<T extends ProviderPlugin>(plugin: T): T {
  if (
    plugin.manifest.apiVersion !== 1 ||
    !plugin.manifest.extensions.includes("provider")
  )
    throw new Error("Unsupported provider add-on API version or extension.");
  if (!/^[a-z][a-z0-9-]*$/.test(plugin.manifest.id))
    throw new Error("Invalid add-on ID.");
  if (
    new Set(plugin.connections.map((connection) => connection.connectionId))
      .size !== plugin.connections.length
  )
    throw new Error("Duplicate add-on connection ID.");
  return plugin;
}
export function defineProviderPlugins<T extends ProviderPlugin>(
  plugins: T[],
): T[] {
  const ids = new Set<string>();
  const routes = new Set<string>();
  const protocols = new Set<string>();
  const nodeTypes = new Set<string>();
  for (const plugin of plugins) {
    defineProviderPlugin(plugin);
    if (ids.has(plugin.manifest.id))
      throw new Error(`Duplicate add-on ID: ${plugin.manifest.id}`);
    ids.add(plugin.manifest.id);
    for (const descriptor of plugin.protocols ?? []) {
      if (!/^[a-z][a-z0-9-]*$/.test(descriptor.protocol))
        throw new Error(`Invalid provider protocol: ${descriptor.protocol}`);
      if (protocols.has(descriptor.protocol))
        throw new Error(`Duplicate provider protocol: ${descriptor.protocol}`);
      protocols.add(descriptor.protocol);
    }
    for (const connection of plugin.connections) {
      const route = connection.connectionId;
      if (routes.has(route))
        throw new Error(`Duplicate add-on connection: ${route}`);
      routes.add(route);
    }
    for (const node of plugin.nodes ?? []) {
      if (!/^[a-z][a-z0-9-]*$/.test(node.type))
        throw new Error(`Invalid canvas node type: ${node.type}`);
      if (nodeTypes.has(node.type))
        throw new Error(`Duplicate canvas node type: ${node.type}`);
      nodeTypes.add(node.type);
    }
  }
  return plugins;
}
