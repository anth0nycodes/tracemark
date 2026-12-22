import {
  classRegistry,
  controlsUtils,
  Textbox,
  type GraphemeData,
  type TPointerEvent,
  type Transform,
} from "fabric";

const TEXTBOX_MAX_AUTO_WIDTH = 500;

type AutoWidthTextboxOptions = ConstructorParameters<typeof Textbox>[1] & {
  autoWidth?: boolean;
};

// Dragging a side handle hands width control over to the user. This has to
// happen before Fabric applies the new width, otherwise initDimensions snaps
// it straight back to the text's width and the drag does nothing
function resizeManually(
  eventData: TPointerEvent,
  transform: Transform,
  x: number,
  y: number
) {
  (transform.target as AutoWidthTextbox).autoWidth = false;
  return controlsUtils.changeWidth(eventData, transform, x, y);
}

/**
 * A Textbox that hugs its text, growing up to a max width before it wraps.
 * Once resized from a side handle, it keeps the width the user chose.
 * Words too long for a line are broken across lines instead of widening it.
 *
 * @remarks
 * Registered with Fabric's classRegistry so undo/redo (which round-trips the
 * canvas through JSON) rebuilds it with its sizing mode intact.
 */
export class AutoWidthTextbox extends Textbox {
  static override type = "AutoWidthTextbox";
  static override customProperties = ["autoWidth"];

  declare autoWidth: boolean;

  constructor(text: string, options?: AutoWidthTextboxOptions) {
    super(text, { autoWidth: true, ...options } as AutoWidthTextboxOptions);
  }

  static override createControls() {
    const { controls } = super.createControls();
    for (const sideHandle of [controls.ml, controls.mr]) {
      if (sideHandle) sideHandle.actionHandler = resizeManually;
    }
    return { controls };
  }

  override initDimensions() {
    if (!this.initialized || !this.autoWidth) {
      super.initDimensions();
      return;
    }

    // Wrap at the max width first, then shrink to the longest resulting line.
    // _set skips the re-layout that set("width") triggers, which would recurse
    this._set("width", TEXTBOX_MAX_AUTO_WIDTH);
    super.initDimensions();
    this._set(
      "width",
      Math.max(this.minWidth, Math.ceil(this.calcTextWidth()))
    );
  }

  // Fabric widens the box to fit its longest word. This wraps between words
  // the same way, but splits a word that can't fit on a line by itself
  override _wrapLine(
    lineIndex: number,
    desiredWidth: number,
    { wordsData }: GraphemeData,
    reservedSpace = 0
  ): string[][] {
    const maxLineWidth = desiredWidth - reservedSpace;
    const wrappedLines: string[][] = [];
    let currentLine: string[] = [];
    let currentLineWidth = 0;
    let charOffset = 0;

    const startNewLine = () => {
      wrappedLines.push(currentLine);
      currentLine = [];
      currentLineWidth = 0;
    };

    wordsData[lineIndex]?.forEach(({ word, width: wordWidth }, wordIndex) => {
      if (wordIndex > 0) {
        const spaceWidth = this._measureWord([" "], lineIndex, charOffset);
        charOffset++;
        if (currentLineWidth + spaceWidth + wordWidth > maxLineWidth) {
          // the space is dropped at a wrap, Fabric accounts for it
          startNewLine();
        } else {
          currentLine.push(" ");
          currentLineWidth += spaceWidth;
        }
      }

      if (wordWidth <= maxLineWidth) {
        currentLine.push(...word);
        currentLineWidth += wordWidth;
      } else {
        word.forEach((grapheme, graphemeIndex) => {
          const graphemeWidth = this._measureWord(
            [grapheme],
            lineIndex,
            charOffset + graphemeIndex
          );
          // keeps the box at least one character wide
          this.dynamicMinWidth = Math.max(this.dynamicMinWidth, graphemeWidth);
          if (
            currentLine.length > 0 &&
            currentLineWidth + graphemeWidth > maxLineWidth
          ) {
            startNewLine();
          }
          currentLine.push(grapheme);
          currentLineWidth += graphemeWidth;
        });
      }
      charOffset += word.length;
    });

    wrappedLines.push(currentLine);
    return wrappedLines;
  }

  // How many characters (a space or newline) sit between this line and the
  // next. Fabric assumes 1, but a line broken mid-word drops nothing, and
  // counting one anyway would shift the caret on every line after it
  override missingNewlineOffset(
    lineIndex: number,
    skipWrapping?: boolean
  ): 0 | 1 {
    const line = this._styleMap[lineIndex];
    const nextLine = this._styleMap[lineIndex + 1];
    const lineLength = this._textLines[lineIndex]?.length;
    if (skipWrapping || !line || !nextLine || lineLength === undefined) {
      return 1;
    }

    const isBrokenMidWord =
      nextLine.line === line.line &&
      nextLine.offset === line.offset + lineLength;
    return isBrokenMidWord ? 0 : 1;
  }
}

classRegistry.setClass(AutoWidthTextbox);
