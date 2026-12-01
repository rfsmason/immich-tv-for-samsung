import { remoteKeys } from "../../platform/tizen/keys";
import { focusWithoutPageScroll } from "../grid-presentation";

// An album header's Pin button, left of the sort order button.
// OK pins or unpins the album; Right reaches the sort button, Down the first
// asset. Other collections hide it.

export type AlbumPinControl = {
  focus(): boolean;
  handleKeydown(event: KeyboardEvent, keyCode: number): boolean;
  isFocused(): boolean;
  // Shows the button with the album's pinned state, or hides it.
  render(pinned: boolean | null): void;
};

type AlbumPinControlOptions = {
  button: HTMLButtonElement;
  onDown(): void;
  onLeft(): void;
  onRight(): void;
  onToggle(): void;
};

export function createAlbumPinControl(options: AlbumPinControlOptions): AlbumPinControl {
  const { button } = options;

  function isFocused(): boolean {
    return button.ownerDocument.activeElement === button;
  }

  return {
    focus() {
      if (button.hidden) {
        return false;
      }

      focusWithoutPageScroll(button);
      return true;
    },
    handleKeydown(event, keyCode) {
      if (!isFocused()) {
        return false;
      }

      const action =
        keyCode === remoteKeys.enter
          ? options.onToggle
          : keyCode === remoteKeys.down
            ? options.onDown
            : keyCode === remoteKeys.left
              ? options.onLeft
              : keyCode === remoteKeys.right
                ? options.onRight
                : null;

      if (action) {
        event.preventDefault();
        action();
        return true;
      }

      if (keyCode === remoteKeys.up) {
        event.preventDefault();
        return true;
      }

      return false;
    },
    isFocused,
    render(pinned) {
      button.hidden = pinned === null;
      button.setAttribute("aria-pressed", pinned ? "true" : "false");
      button.setAttribute("aria-label", pinned ? "Unpin album" : "Pin album");
      button.title = pinned ? "Pinned" : "Pin album";
    }
  };
}
