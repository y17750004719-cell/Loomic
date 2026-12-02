import { ComposerBoundaryContext } from "@/components/canvas/composer-boundary";
import { sanitizeErrorMessage } from "@/lib/error-message";
import { imageActionAdapters } from "@/providers/addons";
import type { CanvasNodeUi, NodeDescriptor } from "@loomic/addon-sdk";
import {
  type InternalNode,
  type NodeTypes,
  useReactFlow,
  useStore,
  useUpdateNodeInternals,
  useViewport,
} from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import {
  type ComponentType,
  type ReactElement,
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AddonGenerationComposer,
  AddonGenerationFrame,
} from "../nodes/addon-generation-frame";
import { GenerationComposer } from "../nodes/generation-composer";
import { GenerationNode, generationFrameSize } from "../nodes/generation-node";
import { ImageEraseEditor } from "../nodes/image-erase-editor";
import { ImageExpandEditor } from "../nodes/image-expand-editor";
import { ImageInputNode } from "../nodes/image-input-node";
import { ImagePreviewNode } from "../nodes/image-preview-node";
import { ImageRegionEditor, pngFile } from "../nodes/image-region-editor";
import { SelectionToolbar } from "../nodes/selection-toolbar";
import { SelectionToolbarSettings } from "../nodes/selection-toolbar-settings";
import { WorkflowNodeFrame, WorkflowPort } from "../nodes/workflow-node-frame";
import type { ImageAction } from "./image-action";
import { getWorkflowNodeBlockingState } from "./node-blocking";
import { useSelectionTools } from "./selection-tools";
import { stableKey } from "./sync";

import { addonNodes } from "@/providers/addon-nodes";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";

const PortContext = createContext<{
  inputs: ReadonlySet<string>;
  connectable: boolean;
}>({ inputs: new Set(), connectable: false });

const GenerationContext = createContext<{
  node: NodeProps;
  descriptor?: NodeDescriptor | undefined;
} | null>(null);

const ComposerPositionContext = createContext<{ x: number; y: number } | null>(
  null,
);

const canvasUi: CanvasNodeUi<ReactNode, ReactElement> = {
  Generation(content) {
    const context = useContext(GenerationContext);
    const position = useContext(ComposerPositionContext);
    if (!context) return <></>;
    if (position) {
      return (
        <AddonGenerationComposer
          node={context.node as NodeProps<WorkflowNode>}
          content={content}
          position={position}
        />
      );
    }
    return (
      <AddonGenerationFrame
        node={context.node as NodeProps<WorkflowNode>}
        descriptor={context.descriptor}
        content={content}
      />
    );
  },
  InputRow({ portId, label, children }) {
    const { inputs, connectable } = useContext(PortContext);
    return (
      <div className="workflow-input-row">
        {inputs.has(portId) && (
          <WorkflowPort
            type="target"
            id={portId}
            title={label}
            connectable={connectable}
          />
        )}
        {children}
      </div>
    );
  },
  ImageOutputPort({ connectable, label }) {
    const ports = useContext(PortContext);
    return (
      <WorkflowPort
        type="source"
        id="image"
        title={label}
        connectable={connectable && ports.connectable}
      />
    );
  },
};

function AddonNodeFrame({
  node,
  descriptor,
  children,
}: {
  node: NodeProps;
  descriptor: NodeDescriptor | undefined;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const updateNodeInternals = useUpdateNodeInternals();
  const id = node.id;
  useLayoutEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let lastLayout: string | undefined;
    const measure = () => {
      const layout = JSON.stringify(
        Array.from(
          frame.querySelectorAll<HTMLElement>(".workflow-handle"),
          (port) => [
            port.dataset.handleid,
            port.dataset.handlepos,
            port.offsetLeft,
            port.offsetTop,
          ],
        ),
      );
      if (layout === lastLayout) return;
      lastLayout = layout;
      updateNodeInternals(id);
    };
    // The canvas observes node dimensions. Port positions can change without a node resize.
    const changes = new MutationObserver(measure);
    changes.observe(frame, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    frame.addEventListener("load", measure, true);
    measure();
    return () => {
      changes.disconnect();
      frame.removeEventListener("load", measure, true);
    };
  }, [id, updateNodeInternals]);

  const ports =
    descriptor?.getPorts?.({ type: descriptor.type, data: node.data }) ??
    descriptor?.ports;
  return (
    <WorkflowNodeFrame
      ref={ref}
      className="bg-card text-card-foreground shadow-card"
    >
      <PortContext.Provider
        value={{
          inputs: new Set(ports?.map((port) => port.input)),
          connectable: node.isConnectable,
        }}
      >
        {children}
      </PortContext.Provider>
    </WorkflowNodeFrame>
  );
}

const addonNodeTypes = Object.fromEntries(
  addonNodes.map((node) => [
    node.type,
    function AddonNode(props: NodeProps) {
      const { addonHost, addonCanvasContexts } = useWorkflowCanvas();
      const Component = node.component as ComponentType<
        Record<string, unknown>
      >;
      const content = (
        <Component
          {...props}
          host={addonHost}
          canvasState={addonCanvasContexts[node.manifest.id]}
          {...(node.canvasFrame ? { canvasUi } : {})}
        />
      );
      if (node.canvasFrame === "generation") {
        return (
          <GenerationContext.Provider
            value={{ node: props, descriptor: node.descriptor }}
          >
            {content}
          </GenerationContext.Provider>
        );
      }
      return node.canvasFrame ? (
        <AddonNodeFrame node={props} descriptor={node.descriptor}>
          {content}
        </AddonNodeFrame>
      ) : (
        content
      );
    },
  ]),
);

function UnknownWorkflowNode({ id, type }: NodeProps<WorkflowNode>) {
  const { deleteElements } = useReactFlow<WorkflowNode>();
  return (
    <article className="w-64 space-y-2 rounded border border-dashed border-border bg-card p-3 text-sm">
      <strong>此节点来自未安装的插件</strong>
      <p className="break-all text-xs text-muted-foreground">{type}</p>
      <button
        type="button"
        className="nodrag rounded border border-border px-2 py-1 text-xs"
        onClick={() => void deleteElements({ nodes: [{ id }] })}
      >
        删除节点
      </button>
    </article>
  );
}

const knownNodeTypes: NodeTypes = {
  ...addonNodeTypes,
  "image-input": ImageInputNode,
  "image-generator": GenerationNode,
  "video-generator": GenerationNode,
  "image-preview": ImagePreviewNode,
};

export const nodeTypes: NodeTypes = new Proxy(knownNodeTypes, {
  get(target, property, receiver) {
    if (typeof property !== "string")
      return Reflect.get(target, property, receiver);
    return Reflect.get(target, property, receiver) ?? UnknownWorkflowNode;
  },
});

const generationAddonTypes = new Set(
  addonNodes
    .filter((addon) => addon.canvasFrame === "generation")
    .map((addon) => addon.type),
);

export function SelectedGenerationComposer({
  hideToolbar = false,
  nodeDragging = false,
}: { hideToolbar?: boolean; nodeDragging?: boolean }) {
  const { overlayBlocked } = useWorkflowCanvas();
  const node = useStore((state) => {
    if (state.userSelectionActive) return;
    let selected: WorkflowNode | undefined;
    for (const candidate of state.nodes as WorkflowNode[]) {
      if (!candidate.selected) continue;
      if (selected) return;
      selected = candidate;
    }
    if (selected)
      return state.nodeLookup.get(selected.id) as InternalNode<WorkflowNode>;
  });
  if (!node || overlayBlocked) return null;
  return (
    <GenerationComposerOverlay
      key={node.id}
      node={node}
      hideToolbar={hideToolbar}
      dragging={nodeDragging || node.dragging === true}
    />
  );
}

function GenerationComposerOverlay({
  node,
  hideToolbar,
  dragging,
}: {
  node: InternalNode<WorkflowNode>;
  hideToolbar: boolean;
  dragging: boolean;
}) {
  const {
    accessToken,
    actions,
    refreshImageActions,
    imageModels,
    openImageTools,
    runImageAction,
    nodesRef,
    composerBoundaryRef,
    imageConnection,
    resolveIncomingImages,
    selectOutput,
    uploadAsset,
    appendImage,
  } = useWorkflowCanvas();
  const [settings, setSettings] = useState<{
    entry: "layout" | ImageAction;
    trigger: HTMLElement;
    open: boolean;
  }>();
  const { preference, setPreference } = useSelectionTools();
  const goToImageTools = (action?: ImageAction) => {
    void openImageTools?.(action).catch((error) =>
      setActionError(
        sanitizeErrorMessage(error, "画布保存失败，无法打开设置。"),
      ),
    );
  };
  const [editor, setEditor] = useState<{ assetId: string }>();
  const [regionEdit, setRegionEdit] = useState<{
    operation: ImageAction;
    assetId: string;
  }>();
  const [preparedSource, setPreparedSource] = useState<{
    key: string;
    prepared?: Awaited<
      ReturnType<(typeof imageActionAdapters)[number]["prepare"]>
    >;
    error?: string;
  }>();
  const [actionError, setActionError] = useState("");
  const [failedAction, setFailedAction] = useState<ImageAction>();
  const [preparingAction, setPreparingAction] = useState<ImageAction | null>(
    null,
  );
  const busy = useRef(false);
  const nodeBlock = getWorkflowNodeBlockingState(
    node.data,
    imageConnection?.nodeId === node.id,
  );
  const activeImageActionKey = useStore((state) =>
    (state.nodes as WorkflowNode[])
      .filter(
        (candidate) =>
          candidate.data.imageAction?.sourceNodeId === node.id &&
          (candidate.data.status === "queued" ||
            candidate.data.status === "running"),
      )
      .map((candidate) => candidate.data.imageAction?.kind)
      .filter((kind): kind is ImageAction => Boolean(kind))
      .sort()
      .join(","),
  );
  const activeImageActions = new Set<ImageAction>(
    activeImageActionKey
      ? (activeImageActionKey.split(",") as ImageAction[])
      : [],
  );
  const [portalTarget, setPortalTarget] = useState<HTMLDivElement | null>(null);
  const openSettings = (
    entry: "layout" | ImageAction,
    trigger?: HTMLElement,
  ) => {
    const anchor = trigger ?? portalTarget;
    if (anchor) setSettings({ entry, trigger: anchor, open: true });
  };
  useLayoutEffect(() => {
    setPortalTarget(composerBoundaryRef?.current ?? null);
  }, [composerBoundaryRef]);
  const viewport = useViewport();
  const activeSource =
    regionEdit && regionEdit.operation !== "expand"
      ? actions?.[regionEdit.operation]
      : undefined;
  const sourceKey = stableKey([regionEdit, activeSource, accessToken]);
  const activeAdapter = imageActionAdapters.find(
    (item) => item.sourceType === activeSource?.type,
  );
  useEffect(() => {
    if (!regionEdit || !activeSource || !activeAdapter) {
      if (preparedSource?.key !== undefined) setPreparedSource(undefined);
      return;
    }
    if (preparedSource?.key === sourceKey) return;
    let cancelled = false;
    void activeAdapter
      .prepare(accessToken, regionEdit.operation, activeSource)
      .then(
        (prepared) => {
          if (!cancelled) setPreparedSource({ key: sourceKey, prepared });
        },
        (error) => {
          if (!cancelled)
            setPreparedSource({
              key: sourceKey,
              error: sanitizeErrorMessage(error, "图片工具来源无法加载。"),
            });
        },
      );
    return () => {
      cancelled = true;
    };
  }, [
    regionEdit,
    activeSource,
    activeAdapter,
    sourceKey,
    accessToken,
    preparedSource?.key,
  ]);
  const currentPreparation =
    preparedSource?.key === sourceKey ? preparedSource : undefined;
  const prepared = activeAdapter && currentPreparation?.prepared;
  const sourceError =
    activeSource && activeSource.type !== "model" && !activeAdapter
      ? "图片工具来源不可用，请重新配置。"
      : currentPreparation?.error;
  const source =
    prepared && activeSource && regionEdit && runImageAction
      ? {
          label: prepared.label,
          submit: async (selection: HTMLCanvasElement | null, note: string) => {
            const { operation, assetId } = regionEdit;
            let maskAssetId: string | undefined;
            if (prepared.createMask) {
              if (!selection || !uploadAsset)
                throw new Error("无法上传选区蒙版。");
              maskAssetId = await uploadAsset(
                await pngFile(prepared.createMask(selection), "蒙版.png"),
              );
            }
            await runImageAction({
              kind: operation,
              sourceNodeId: node.id,
              imageAssetId: assetId,
              ...(maskAssetId ? { maskAssetId } : {}),
              ...(operation === "repaint" ? { note } : {}),
              source: activeSource,
            });
          },
        }
      : undefined;

  if (composerBoundaryRef && !portalTarget) return null;

  const isVideo = node.type === "video-generator";
  const generation =
    isVideo ||
    node.type === "image-generator" ||
    generationAddonTypes.has(node.type);
  const output = node.data.outputs?.find(
    (item) => item.id === node.data.currentOutputId,
  );
  const image =
    node.type === "image-input"
      ? {
          assetId: node.data.assetId,
          label: node.data.fileName ?? node.data.label,
        }
      : node.type === "image-preview"
        ? resolveIncomingImages(node.id)[0]
        : generation && output?.mimeType.startsWith("image/")
          ? { assetId: output.assetId, label: "生成结果" }
          : undefined;
  const video = isVideo && output?.mimeType.startsWith("video/") === true;
  const assetId = video ? output?.assetId : image?.assetId;
  const { x, y } = node.internals.positionAbsolute;
  const size = generationFrameSize({ ...node, ...node.measured }, isVideo);
  const top = viewport.y + y * viewport.zoom;
  const bottom = top + size.height * viewport.zoom;
  const toolbarVisible =
    !editor &&
    !regionEdit &&
    !hideToolbar &&
    !dragging &&
    !node.resizing &&
    top < (portalTarget?.clientHeight ?? 0) &&
    bottom > 0 &&
    viewport.x + x * viewport.zoom < (portalTarget?.clientWidth ?? 0) &&
    viewport.x + (x + size.width) * viewport.zoom > 0;
  const position = {
    x: viewport.x + (x + size.width / 2) * viewport.zoom,
    y: bottom + 8,
  };
  const AddonNode = addonNodeTypes[node.type];
  return createPortal(
    <ComposerBoundaryContext.Provider
      value={composerBoundaryRef ? { boundaryRef: composerBoundaryRef } : null}
    >
      {portalTarget && assetId && toolbarVisible && (
        <SelectionToolbar
          x={position.x}
          top={top}
          assetId={assetId}
          video={video}
          preference={preference}
          blocked={nodeBlock.blocked}
          busy={preparingAction !== null}
          disabledActions={activeImageActions}
          outputs={node.data.outputs}
          currentOutputId={node.data.currentOutputId}
          onSelectOutput={(id) => {
            if (!nodeBlock.blocked) selectOutput(node.id, id);
          }}
          onCrop={() => {
            if (!nodeBlock.blocked && preparingAction === null)
              setEditor({ assetId });
          }}
          onSettings={(trigger) => {
            if (!nodeBlock.blocked && preparingAction === null)
              openSettings("layout", trigger);
          }}
          onAction={(action) => {
            if (
              nodeBlock.blocked ||
              preparingAction !== null ||
              busy.current ||
              activeImageActions.has(action)
            )
              return;
            if (action === "expand") {
              setActionError("");
              setRegionEdit({ assetId, operation: action });
              return;
            }
            const source = actions?.[action];
            if (source?.type === "model" || (!source && action !== "cutout")) {
              setRegionEdit({ assetId, operation: action });
              return;
            }
            const adapter = imageActionAdapters.find(
              (item) => item.sourceType === source?.type,
            );
            if (!source || !adapter) {
              openSettings(action);
              return;
            }
            if (
              !runImageAction ||
              !assetId ||
              nodesRef.current.some(
                ({ data }) =>
                  data.imageAction?.sourceNodeId === node.id &&
                  data.imageAction.kind === action &&
                  (data.status === "queued" || data.status === "running"),
              )
            )
              return;
            busy.current = true;
            setPreparingAction(action);
            setActionError("");
            setFailedAction(undefined);
            void (async () => {
              try {
                const prepared = await adapter.prepare(
                  accessToken,
                  action,
                  source,
                );
                if (prepared.createMask) {
                  const nextRegion = { assetId, operation: action };
                  setPreparedSource({
                    key: stableKey([nextRegion, source, accessToken]),
                    prepared,
                  });
                  setRegionEdit(nextRegion);
                } else
                  await runImageAction({
                    kind: action,
                    sourceNodeId: node.id,
                    imageAssetId: assetId,
                    source,
                  });
              } catch (error) {
                setFailedAction(action);
                setActionError(
                  sanitizeErrorMessage(error, "图片工具无法提交。"),
                );
              } finally {
                busy.current = false;
                setPreparingAction(null);
              }
            })();
          }}
        />
      )}
      {settings && (
        <SelectionToolbarSettings
          {...settings}
          token={accessToken}
          imageModels={imageModels}
          globalActions={actions}
          refreshImageActions={refreshImageActions}
          openImageTools={goToImageTools}
          preference={preference}
          setPreference={setPreference}
          onClose={() => setSettings({ ...settings, open: false })}
        />
      )}
      {actionError && (
        <p
          role="alert"
          className="absolute top-3 left-1/2 -translate-x-1/2 rounded-lg bg-card px-3 py-2 text-sm text-destructive shadow-card"
        >
          {actionError}
          {failedAction && (
            <button
              type="button"
              className="ml-2 underline"
              onClick={() => openSettings(failedAction)}
            >
              前往设置
            </button>
          )}
        </p>
      )}
      {editor && uploadAsset && appendImage && (
        <ImageRegionEditor
          assetId={editor.assetId}
          onClose={() => setEditor(undefined)}
          onSave={async (file, width, height) => {
            const result = await uploadAsset(file);
            appendImage(node.id, {
              assetId: result,
              label: "裁剪结果",
              fileName: file.name,
              aspectRatio: `${width}:${height}`,
            });
          }}
        />
      )}
      {regionEdit?.operation === "expand" ? (
        <ImageExpandEditor
          key={regionEdit.assetId}
          assetId={regionEdit.assetId}
          nodeId={node.id}
          frame={{
            left: viewport.x + x * viewport.zoom,
            top,
            width: size.width * viewport.zoom,
            height: size.height * viewport.zoom,
          }}
          boundary={portalTarget}
          settingsOpen={settings?.open === true}
          onSettings={(trigger) => openSettings("expand", trigger)}
          onClose={() => setRegionEdit(undefined)}
        />
      ) : (
        regionEdit && (
          <ImageEraseEditor
            assetId={regionEdit.assetId}
            operation={regionEdit.operation}
            source={source}
            sourceLoading={Boolean(activeAdapter && !currentPreparation)}
            sourceError={sourceError}
            sourceKey={sourceKey}
            nodeId={node.id}
            left={viewport.x + x * viewport.zoom}
            top={top}
            width={size.width * viewport.zoom}
            height={size.height * viewport.zoom}
            onSettings={(trigger) =>
              openSettings(regionEdit.operation, trigger)
            }
            onClose={() => {
              setRegionEdit(undefined);
              setPreparedSource(undefined);
            }}
          />
        )
      )}
      {generation && !regionEdit && (
        <div hidden={dragging}>
          {AddonNode ? (
            <ComposerPositionContext.Provider value={position}>
              <AddonNode
                {...node}
                {...size}
                selected
                dragging={node.dragging ?? false}
                draggable={node.draggable ?? true}
                selectable={node.selectable ?? true}
                deletable={node.deletable ?? true}
                isConnectable={node.connectable ?? true}
                zIndex={node.internals.z}
                positionAbsoluteX={x}
                positionAbsoluteY={y}
              />
            </ComposerPositionContext.Provider>
          ) : (
            <GenerationComposer
              id={node.id}
              data={node.data}
              isVideo={isVideo}
              position={position}
            />
          )}
        </div>
      )}
    </ComposerBoundaryContext.Provider>,
    portalTarget ?? document.body,
  );
}
