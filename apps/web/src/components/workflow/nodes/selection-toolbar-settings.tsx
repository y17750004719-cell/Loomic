import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs } from "@base-ui/react/tabs";
import type { WorkflowActions } from "@loomic/shared";
import type { Definition } from "@loomic/addon-runninghub/workflow";
import { GripVertical, Pin, PinOff, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type ImageAction,
  actionLabels,
  readDefinitions,
} from "../utils/image-action";
import {
  type SelectionTool,
  type SelectionToolPreference,
  allSelectionTools,
  defaultSelectionTools,
  moveSelectionTool,
  selectionTools,
} from "../utils/selection-tools";
import { ImageActionSettings } from "./image-action-settings";

type ToolbarSettingsEntry = "layout" | ImageAction;
const tabList = "flex gap-1 rounded-lg bg-muted p-1";
const tab =
  "rounded-md px-3 py-1.5 font-medium text-muted-foreground data-active:bg-background data-active:text-foreground data-active:shadow-sm focus-visible:outline-2 focus-visible:outline-ring";
const transferType = "application/x-loomic-selection-tool";
const actions = ["cutout", "erase"] as const;

export function SelectionToolbarSettings({
  open,
  entry,
  trigger,
  token,
  saved,
  onSave,
  preference,
  setPreference,
  onClose,
}: {
  open: boolean;
  entry: ToolbarSettingsEntry;
  trigger: HTMLElement;
  token: string;
  saved: WorkflowActions | undefined;
  onSave: (actions: WorkflowActions) => void;
  preference: SelectionToolPreference;
  setPreference: (preference: SelectionToolPreference) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[85dvh] overflow-y-auto motion-reduce:animate-none sm:max-w-xl"
        finalFocus={() => (trigger.isConnected ? trigger : true)}
      >
        <DialogHeader>
          <DialogTitle>自定义工具栏</DialogTitle>
          <DialogDescription>
            排列常用工具，或为抠图和擦除绑定来源。
          </DialogDescription>
        </DialogHeader>
        <Tabs.Root
          defaultValue={
            entry === "cutout" || entry === "erase" ? "sources" : "layout"
          }
          className="grid gap-4"
        >
          <Tabs.List aria-label="工具栏设置" className={tabList}>
            <Tabs.Tab value="layout" className={tab}>
              工具排列
            </Tabs.Tab>
            <Tabs.Tab value="sources" className={tab}>
              工具来源
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="layout" className="grid gap-4">
            <ToolArrangement
              preference={preference}
              setPreference={setPreference}
            />
          </Tabs.Panel>
          <Tabs.Panel value="sources" className="grid gap-4">
            <ToolSources
              initialAction={entry === "erase" ? "erase" : "cutout"}
              token={token}
              saved={saved}
              onSave={onSave}
            />
          </Tabs.Panel>
        </Tabs.Root>
      </DialogContent>
    </Dialog>
  );
}

function ToolArrangement({
  preference,
  setPreference,
}: {
  preference: SelectionToolPreference;
  setPreference: (preference: SelectionToolPreference) => void;
}) {
  const { pinned, showNames } = preference;
  const more = allSelectionTools.filter((id) => !pinned.includes(id));
  const focusPin = useRef<SelectionTool>(undefined);
  const pinButtons = useRef<Partial<Record<SelectionTool, HTMLButtonElement>>>(
    {},
  );
  const move = (id: SelectionTool, index: number) => {
    const next = moveSelectionTool(pinned, id, index);
    if (next !== pinned) setPreference({ ...preference, pinned: next });
  };
  const row = (id: SelectionTool, index?: number) => {
    const { label, icon: Icon } = selectionTools[id];
    const isPinned = index !== undefined;
    const pinLabel = `${isPinned ? "取消固定" : "固定"}${label}`;
    const PinIcon = isPinned ? PinOff : Pin;
    return (
      <li
        key={id}
        className="flex items-center gap-2 rounded-lg border border-border px-2 py-1"
        onDragOver={
          isPinned
            ? (event) => {
                if (!event.dataTransfer.types.includes(transferType)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }
            : undefined
        }
        onDrop={
          isPinned
            ? (event) => {
                event.preventDefault();
                const id = pinned.find(
                  (item) => item === event.dataTransfer.getData(transferType),
                );
                if (id) move(id, index);
              }
            : undefined
        }
      >
        {isPinned && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="cursor-grab active:cursor-grabbing"
            aria-label={`调整${label}顺序`}
            title="拖动或按上、下方向键排序"
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData(transferType, id);
              event.dataTransfer.effectAllowed = "move";
            }}
            onKeyDown={(event) => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              event.stopPropagation();
              move(id, index + (event.key === "ArrowUp" ? -1 : 1));
            }}
          >
            <GripVertical aria-hidden="true" />
          </Button>
        )}
        <Icon
          size={16}
          aria-hidden="true"
          className="shrink-0 text-muted-foreground"
        />
        <span className="flex-1">{label}</span>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          ref={(element) => {
            if (!element) return;
            pinButtons.current[id] = element;
          }}
          aria-label={pinLabel}
          title={pinLabel}
          onClick={() => {
            focusPin.current = id;
            setPreference({
              ...preference,
              pinned: isPinned
                ? pinned.filter((item) => item !== id)
                : [...pinned, id],
            });
          }}
        >
          <PinIcon aria-hidden="true" />
        </Button>
      </li>
    );
  };
  useEffect(() => {
    if (!focusPin.current) return;
    pinButtons.current[focusPin.current]?.focus();
    focusPin.current = undefined;
  }, [pinned]);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <div className="mb-2 flex h-8 items-center justify-between gap-1">
            <h3 className="font-medium">已固定</h3>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setPreference(defaultSelectionTools)}
            >
              <RotateCcw aria-hidden="true" />
              恢复默认
            </Button>
          </div>
          {pinned.length ? (
            <ol aria-label="已固定" className="grid gap-2">
              {pinned.map(row)}
            </ol>
          ) : (
            <p className="text-muted-foreground">暂无固定工具</p>
          )}
        </div>
        <div className="min-w-0">
          <h3 className="mb-2 flex h-8 items-center font-medium">更多工具</h3>
          {more.length ? (
            <ul aria-label="更多工具" className="grid gap-2">
              {more.map((id) => row(id))}
            </ul>
          ) : (
            <p className="text-muted-foreground">所有工具均已固定</p>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
        <label className="flex items-center gap-2">
          <input
            className="size-4 accent-primary"
            type="checkbox"
            checked={showNames}
            onChange={(event) =>
              setPreference({
                ...preference,
                showNames: event.currentTarget.checked,
              })
            }
          />
          显示工具名称
        </label>
        <DialogClose render={<Button type="button" size="sm" />}>
          完成
        </DialogClose>
      </div>
    </>
  );
}

function ToolSources({
  initialAction,
  token,
  saved,
  onSave,
}: {
  initialAction: ImageAction;
  token: string;
  saved: WorkflowActions | undefined;
  onSave: (actions: WorkflowActions) => void;
}) {
  const [definitions, setDefinitions] = useState<Definition[]>();
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    let active = true;
    void readDefinitions(token).then(
      (items) => {
        if (active) setDefinitions(items);
      },
      () => {
        if (active) setLoadError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [token]);
  return (
    <Tabs.Root defaultValue={initialAction} className="grid gap-4">
      <Tabs.List aria-label="选择要配置的工具" className={tabList}>
        {actions.map((action) => (
          <Tabs.Tab value={action} key={action} className={tab}>
            {actionLabels[action]}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {actions.map((action) => (
        <Tabs.Panel key={action} value={action} keepMounted>
          <ImageActionSettings
            action={action}
            definitions={definitions}
            loadError={loadError}
            saved={saved?.[action]}
            onSave={(source) => onSave({ ...saved, [action]: source })}
          />
        </Tabs.Panel>
      ))}
      <div className="flex justify-end border-t border-border pt-4">
        <DialogClose render={<Button type="button" size="sm" />}>
          完成
        </DialogClose>
      </div>
    </Tabs.Root>
  );
}
