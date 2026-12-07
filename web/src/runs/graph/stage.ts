import { type RefObject, useLayoutEffect } from "react";

// The Graph tab takes the stage (Thomas, 2026-12-07; board Proposal-Run-I, option B): the graph is
// sized for the window under the run tabs once they are stuck under the top bar, and opening the
// tab scrolls the page so far, which folds the run header into the top bar's compact form. One
// scrollbar, the page's: scrolling up brings the header back. On a phone the tabs do not stick, and
// the graph keeps its own height (graph.css).

/** Where the stuck strip's bottom edge is in the window, or null when the strip does not stick. */
function stuckBottom(main: HTMLElement, strip: HTMLElement): number | null {
  const style = getComputedStyle(strip);
  if (style.position !== "sticky") return null;
  // a sticky offset counts from the scroll box's content edge, inside its padding
  const top = (Number.parseFloat(style.top) || 0) + (Number.parseFloat(getComputedStyle(main).paddingTop) || 0);
  return main.getBoundingClientRect().top + main.clientTop + top + strip.getBoundingClientRect().height;
}

/** Once `ready`: sizes `--sp-gview-h` on `stage` to the room under the stuck run tabs, kept up to
 * date as the window, the strip or the stage change, and scrolls the page so the stage's tab panel
 * starts right under the strip. */
export function useStage(stage: RefObject<HTMLElement | null>, ready: boolean) {
  useLayoutEffect(() => {
    const el = stage.current;
    const main = el?.closest<HTMLElement>(".sp-main");
    const strip = main?.querySelector<HTMLElement>(".sp-run-tabs-bar");
    const panel = el?.closest<HTMLElement>('[role="tabpanel"]') ?? el;
    if (!ready || !el || !main || !strip || !panel || typeof ResizeObserver === "undefined") return;
    // the page follows the stage under the strip while the layout settles (the toolbar measured,
    // the header folding), until the user scrolls, clicks or types, or after two seconds
    let pin = true;
    const unpin = () => {
      pin = false;
    };
    const timer = setTimeout(unpin, 2000);
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const e of events) main.addEventListener(e, unpin, { passive: true });
    const measure = () => {
      const bottom = stuckBottom(main, strip);
      if (bottom === null) return el.style.removeProperty("--sp-gview-h");
      // the panel's own top padding, kept as the gap above the graph and below it
      const lead = el.getBoundingClientRect().top - panel.getBoundingClientRect().top;
      const room = main.getBoundingClientRect().top + main.clientTop + main.clientHeight - bottom - 2 * lead;
      el.style.setProperty("--sp-gview-h", `${Math.floor(room)}px`);
      if (pin) main.scrollTop += panel.getBoundingClientRect().top - bottom;
    };
    measure();
    const watch = new ResizeObserver(measure);
    for (const box of [main, strip, el]) watch.observe(box);
    return () => {
      watch.disconnect();
      clearTimeout(timer);
      for (const e of events) main.removeEventListener(e, unpin);
    };
  }, [stage, ready]);
}
