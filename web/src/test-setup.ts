// jsdom lacks what Mantine reads at start (matchMedia, ResizeObserver).
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { resetShared } from "./shared";

// the Launch wizard's draft and the Runs list's place live in sessionStorage: a test must not find
// the last one's. First here, so last to run: a page writes its place when it is unmounted.
afterEach(() => window.sessionStorage.clear());
afterEach(cleanup);
afterEach(resetShared);

window.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

// A test that sets a viewport (testing.tsx `viewport`) gets the plain one back afterwards.
const plainMatchMedia = window.matchMedia;
afterEach(() => {
  window.matchMedia = plainMatchMedia;
});

// Mantine's Combobox scrolls the active option into view.
Element.prototype.scrollIntoView ??= () => {};

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// The router's scroll restoration calls scrollTo, which jsdom does not implement (FU-P3-23).
window.scrollTo = () => {};

// jsdom has no SVG layout: React Flow measures edge labels with getBBox
if (!("getBBox" in SVGElement.prototype)) {
  Object.defineProperty(SVGElement.prototype, "getBBox", { value: () => ({ x: 0, y: 0, width: 0, height: 0 }) });
}
