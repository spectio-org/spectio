// Adapted from depictio depictio/viewer/src/chrome/ServerStatusBadge.tsx, server/ServerInfoPopover.tsx and server/ServerInfoPanel.tsx (MIT, same author)
import { Popover } from "@mantine/core";
import { useWho } from "../../access";
import type { ServerVersion } from "../../api";
import { Icon } from "../../icons";
import { executorLabel } from "../../runs/stateWord";

const DOCS = "https://spectio.pages.dev/";
const ISSUES = "https://github.com/spectio-org/spectio/issues";
const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" } as const;

interface Props {
  open: boolean;
  server: ServerVersion | null;
  down: string | null;
}

/** The sidebar's server status: a version badge, online or not, that opens a popover with the
 * version, the mode (central or single), the executor and the links to the docs and the issues. */
export function ServerStatus({ open, server, down }: Props) {
  const { central, ready } = useWho();
  return (
    <Popover position="right-end" offset={10} width={300} shadow="md" withinPortal closeOnEscape trapFocus returnFocus>
      <Popover.Target>
        <button type="button" className="sp-status" data-down={!!down || undefined}>
          <span className="sp-dot" aria-hidden="true" />
          <span className={open ? "sp-status-text" : "sp-sr"}>
            {server ? (
              <>
                Online <span className="sp-status-version">v{server.version.replace(/^v/, "")}</span>
              </>
            ) : down ? (
              "Server not reached"
            ) : (
              "Connecting…"
            )}
          </span>
        </button>
      </Popover.Target>
      <Popover.Dropdown aria-label="Server information">
        {server ? (
          <dl className="sp-server-info">
            <div><dt>Version</dt><dd>{server.version}</dd></div>
            <div><dt>Mode</dt><dd>{!ready ? "…" : central ? "Central" : "Single user"}</dd></div>
            <div><dt>Executor</dt><dd>{executorLabel(server.executor)}</dd></div>
            <div><dt>Server on</dt><dd>{server.node}</dd></div>
          </dl>
        ) : (
          <p className="sp-sub">{down ?? "Connecting to the server…"}</p>
        )}
        <ul className="sp-server-links">
          <li>
            <a href={DOCS} {...EXTERNAL}>
              <Icon name="file" /> Documentation <Icon name="externalLink" label="(opens in a new tab)" />
            </a>
          </li>
          <li>
            <a href={ISSUES} {...EXTERNAL}>
              <Icon name="alert" /> Report an issue <Icon name="externalLink" label="(opens in a new tab)" />
            </a>
          </li>
        </ul>
      </Popover.Dropdown>
    </Popover>
  );
}
