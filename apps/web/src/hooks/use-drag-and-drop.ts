// use-drag-and-drop.ts - Handle Pills and Images drag-to-reorder

import { useState, useCallback } from "react";

export interface UseDragAndDropOptions<T> {
  items: T[];
  onReorder: (items: T[]) => void;
  getId: (item: T) => string;
}

export interface UseDragAndDropReturn {
  draggedId: string | null;
  handleDragStart: (id: string) => void;
  handleDragOver: (e: React.DragEvent, targetId: string) => void;
  handleDragEnd: () => void;
  handleDrop: (targetId: string) => void;
}

export function useDragAndDrop<T>(
  options: UseDragAndDropOptions<T>
): UseDragAndDropReturn {
  const [draggedId, setDraggedId] = useState<string | null>(null);

  const handleDragStart = useCallback((id: string) => {
    setDraggedId(id);
  }, []);

  const handleDragOver = useCallback(
    (e: React.DragEvent, targetId: string) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    },
    []
  );

  const handleDrop = useCallback(
    (targetId: string) => {
      if (!draggedId || draggedId === targetId) return;

      const draggedIndex = options.items.findIndex(
        (item) => options.getId(item) === draggedId
      );
      const targetIndex = options.items.findIndex(
        (item) => options.getId(item) === targetId
      );

      if (draggedIndex === -1 || targetIndex === -1) return;

      const newItems = [...options.items];
      const [draggedItem] = newItems.splice(draggedIndex, 1);
      if (draggedItem === undefined) return;
      newItems.splice(targetIndex, 0, draggedItem);

      options.onReorder(newItems);
    },
    [draggedId, options]
  );

  const handleDragEnd = useCallback(() => {
    setDraggedId(null);
  }, []);

  return {
    draggedId,
    handleDragStart,
    handleDragOver,
    handleDragEnd,
    handleDrop,
  };
}
