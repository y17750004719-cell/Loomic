import { ImageLightbox } from "@/components/chat/image-lightbox-viewer";
import { localMediaUrl } from "@/lib/local-media-url";
import { Scan } from "lucide-react";
import { useState } from "react";

export function WorkflowOriginalImageButton({
  assetId,
  alt,
  resolveAssetId,
}: {
  assetId: string;
  alt: string;
  resolveAssetId?: (() => Promise<string | undefined>) | undefined;
}) {
  const [openAssetId, setOpenAssetId] = useState<string>();
  const [loading, setLoading] = useState(false);
  return (
    <>
      <button
        type="button"
        title="查看原图"
        aria-label="查看原图"
        className="nodrag nowheel inline-flex items-center rounded-lg bg-card/95 p-2 text-muted-foreground shadow-card hover:text-foreground"
        disabled={loading}
        onClick={async () => {
          if (!resolveAssetId) {
            setOpenAssetId(assetId);
            return;
          }
          setLoading(true);
          try {
            setOpenAssetId(await resolveAssetId());
          } finally {
            setLoading(false);
          }
        }}
      >
        <Scan size={12} aria-hidden="true" />
      </button>
      {openAssetId && (
        <ImageLightbox
          src={localMediaUrl("", openAssetId)}
          alt={alt}
          pixelInspection
          onClose={() => setOpenAssetId(undefined)}
        />
      )}
    </>
  );
}
