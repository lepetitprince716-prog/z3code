/** For lists only a pointer can drag: the drag library otherwise explains keys that do nothing, in English. */
export const POINTER_DRAG_ACCESSIBILITY = {
  screenReaderInstructions: { draggable: "" },
  announcements: {
    onDragStart: () => undefined,
    onDragOver: () => undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => undefined,
  },
};
