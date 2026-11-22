import { ImageLightbox } from "@/components/chat/image-lightbox-viewer";
import { localMediaUrl } from "@/lib/local-media-url";
import { Scan } from "lucide-react";
import { useState } from "react";

export function WorkflowOriginalImageButton({
  assetId,
  alt,
}: { assetId: string; alt: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        title="查看原图"
        aria-label="查看原图"
        className="nodrag nowheel inline-flex items-center rounded-lg bg-card/95 p-2 text-muted-foreground shadow-card hover:text-foreground"
        onClick={() => setOpen(true)}
      >
        <Scan size={12} aria-hidden="true" />
      </button>
      {open && (
        <ImageLightbox
          src={localMediaUrl("", assetId)}
          alt={alt}
          pixelInspection
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
