import { useComposerBoundary } from "@/components/canvas/composer-boundary";
import { ImageInputThumbnail } from "@/components/canvas/video-generator-frames";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Image as ImageIcon, ImageUp } from "lucide-react";
import { useRef } from "react";
import { useWorkflowCanvas } from "../workflow-context";

export function ReferenceImageMenu({
  nodeId,
  portId,
  label,
  ariaLabel,
  imageUrl,
  disabled,
}: {
  nodeId: string;
  portId?: string;
  label: string;
  ariaLabel?: string;
  imageUrl?: string | undefined;
  disabled: boolean;
}) {
  const collisionBoundary = useComposerBoundary();
  const { availableImages, startImageSelection, uploadImage } =
    useWorkflowCanvas();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        disabled={disabled}
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) uploadImage(nodeId, file, portId ? { portId } : undefined);
          event.currentTarget.value = "";
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          type="button"
          disabled={disabled}
          render={
            <ImageInputThumbnail
              kind="image"
              label={label}
              aria-label={ariaLabel ?? label}
              imageUrl={imageUrl}
            />
          }
        />
        <DropdownMenuContent
          collisionBoundary={collisionBoundary}
          align="start"
          positionerClassName="z-[110]"
          className="w-44"
        >
          <DropdownMenuItem onClick={() => inputRef.current?.click()}>
            <ImageUp aria-hidden="true" />
            上传图片
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={availableImages.length === 0}
            onClick={() => startImageSelection(nodeId, portId)}
          >
            <ImageIcon aria-hidden="true" />
            从画布选择
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
