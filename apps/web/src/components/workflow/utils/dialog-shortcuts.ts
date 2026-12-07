const dialog = 'dialog[open], [role="dialog"], [role="alertdialog"]';

export function hasOpenDialog(target: EventTarget | null) {
  return Boolean(
    (target instanceof Element && target.closest(dialog)) ||
      document.querySelector(dialog),
  );
}
