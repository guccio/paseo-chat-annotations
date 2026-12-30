/**
 * Narrow structural DOM declarations isolated strictly to `client/web/`.
 *
 * Do NOT add `"DOM"` to `tsconfig.json` or write `/// <reference lib="dom" />`.
 * Do NOT use `declare global` here so these types never leak into cross-platform
 * React Native modules or server code.
 */

export interface WebDOMRect {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export interface WebDOMRectList {
  readonly length: number;
  item(index: number): WebDOMRect | null;
  [index: number]: WebDOMRect | undefined;
}

export interface WebEvent {
  readonly type: string;
  readonly target: unknown;
  readonly defaultPrevented: boolean;
  readonly bubbles: boolean;
  readonly cancelable: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  composedPath?(): readonly unknown[];
}

export interface WebKeyboardEvent extends WebEvent {
  readonly key: string;
  readonly keyCode: number;
  readonly isComposing: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
}

export interface WebMouseEvent extends WebEvent {
  readonly button: number;
}

export interface WebDataTransfer {
  getData(format: string): string;
  setData(format: string, data: string): void;
}

export interface WebClipboardEvent extends WebEvent {
  readonly clipboardData: WebDataTransfer | null;
}

export type WebEventListener = (event: WebEvent) => void;

export interface WebEventListenerOptions {
  capture?: boolean;
  passive?: boolean;
  once?: boolean;
}

export interface WebEventTarget {
  addEventListener(
    type: string,
    listener: WebEventListener,
    options?: boolean | WebEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: WebEventListener,
    options?: boolean | WebEventListenerOptions,
  ): void;
  dispatchEvent(event: WebEvent): boolean;
}

export interface WebNode extends WebEventTarget {
  readonly nodeType: number;
  readonly parentElement: WebElement | null;
  readonly textContent: string | null;
  contains?(other: WebNode | null): boolean;
}

export interface WebStyleDeclaration {
  readonly backgroundColor: string;
  readonly color: string;
  readonly display?: string;
  readonly opacity?: string;
  readonly visibility?: string;
  setProperty(name: string, value: string): void;
  cssText: string;
}

export interface WebShadowRoot extends WebEventTarget {
  readonly host: WebElement;
  innerHTML: string;
  appendChild(node: WebNode): WebNode;
  querySelector(selector: string): WebElement | null;
  contains?(other: WebNode | null): boolean;
}

export interface WebElement extends WebNode {
  readonly tagName: string;
  readonly isConnected?: boolean;
  readonly isContentEditable?: boolean;
  readonly shadowRoot: WebShadowRoot | null;
  readonly style: WebStyleDeclaration;
  textContent: string | null;
  id: string;
  className: string;
  slot: string;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  closest(selector: string): WebElement | null;
  matches?(selector: string): boolean;
  querySelector(selector: string): WebElement | null;
  querySelectorAll(selector: string): ArrayLike<WebElement>;
  getBoundingClientRect(): WebDOMRect;
  getClientRects?(): WebDOMRectList;
  appendChild(node: WebNode): WebNode;
  removeChild?(node: WebNode): WebNode;
  remove(): void;
  attachShadow(init: { mode: "open" | "closed" }): WebShadowRoot;
  focus?(): void;
  blur?(): void;
}

export interface WebTextAreaElement extends WebElement {
  value: string;
  placeholder: string;
  maxLength: number;
  rows: number;
  disabled: boolean;
  readonly selectionStart?: number;
  readonly selectionEnd?: number;
  focus(): void;
  select?(): void;
}

export interface WebButtonElement extends WebElement {
  type: "button" | "submit" | "reset";
  disabled: boolean;
}

export interface WebStyleElement extends WebElement {
  textContent: string | null;
}

export interface WebRange {
  readonly collapsed: boolean;
  readonly startContainer: WebNode;
  readonly startOffset?: number;
  readonly endContainer: WebNode;
  readonly endOffset?: number;
  readonly commonAncestorContainer: WebNode;
  getBoundingClientRect(): WebDOMRect;
  getClientRects(): WebDOMRectList;
}

export interface WebSelection {
  readonly isCollapsed: boolean;
  readonly rangeCount: number;
  readonly anchorNode: WebNode | null;
  readonly focusNode: WebNode | null;
  getRangeAt(index: number): WebRange;
  toString(): string;
  removeAllRanges?(): void;
}

export interface WebDocument extends WebEventTarget {
  readonly body: WebElement | null;
  readonly documentElement: WebElement | null;
  readonly activeElement: WebElement | null;
  createElement(tagName: "textarea"): WebTextAreaElement;
  createElement(tagName: "button"): WebButtonElement;
  createElement(tagName: "style"): WebStyleElement;
  createElement(tagName: string): WebElement;
  getSelection(): WebSelection | null;
}

export interface WebMediaQueryList {
  readonly matches: boolean;
}

export interface WebWindow extends WebEventTarget {
  readonly innerWidth: number;
  readonly innerHeight: number;
  getSelection(): WebSelection | null;
  getComputedStyle?(element: WebElement): WebStyleDeclaration;
  matchMedia?(query: string): WebMediaQueryList;
  requestAnimationFrame?(callback: () => void): number;
  cancelAnimationFrame?(handle: number): void;
  setTimeout(callback: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(handle: ReturnType<typeof setTimeout>): void;
}

export type WebClipboardEventCtor = new (
  type: string,
  eventInitDict?: {
    bubbles?: boolean;
    cancelable?: boolean;
    clipboardData?: WebDataTransfer;
  },
) => WebClipboardEvent;

export type WebDataTransferCtor = new () => WebDataTransfer;

export interface WebGlobals {
  document: WebDocument;
  window: WebWindow;
  ClipboardEvent?: WebClipboardEventCtor;
  DataTransfer?: WebDataTransferCtor;
}
