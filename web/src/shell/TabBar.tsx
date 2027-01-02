import { Drawer } from "@mantine/core";
import { Link, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { Icon } from "../icons";
import { useRunsSearch } from "../runs/runsPlace";
import { NAV } from "./Sidebar";

const more = (item: (typeof NAV)[number]) => "more" in item;

/** The phone's bottom tab bar (MLiteTabbar, G1): a floating paper bar, icon over name, on an
 * opaque backdrop that also covers the bottom inset (ui-spec §4.11); the entries that do not fit
 * are in the More sheet (ui-spec §4.12). */
export function TabBar() {
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const inMore = NAV.find((item) => more(item) && pathname.startsWith(item.to));
  const runsSearch = useRunsSearch();
  return (
    <div className="sp-tabbar">
      <nav aria-label="Main" data-shell="tabbar">
        {NAV.filter((item) => !more(item)).map((item) => (
          <Link key={item.to} to={item.to} search={(item.to === "/runs" ? runsSearch : {}) as never} activeOptions={{ exact: item.exact, includeSearch: false }} className="sp-tab" data-section={item.section}>
            <Icon name={item.icon} size="nav" />
            <span lang="en">{item.label}</span>
          </Link>
        ))}
        <button
          type="button"
          className="sp-tab"
          data-section={inMore?.section}
          aria-current={inMore ? "page" : undefined}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <Icon name="more" size="nav" />
          <span lang="en">More</span>
        </button>
      </nav>
      <Drawer opened={open} onClose={() => setOpen(false)} position="bottom" size="auto" title="More" closeButtonProps={{ "aria-label": "Close" }}>
        <nav aria-label="More" className="sp-more">
          {NAV.filter(more).map((item) => (
            <Link key={item.to} to={item.to} className="sp-nav-item" data-section={item.section} onClick={() => setOpen(false)}>
              <Icon name={item.icon} size="sidebar" />
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
      </Drawer>
    </div>
  );
}
