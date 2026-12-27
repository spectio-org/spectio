import { Alert } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { type RunnerRow, listRunners } from "../api";
import { Icon } from "../icons";

const EVERY = 30_000;

/** One line at the top of Home when the caller has runners and none is online (Thomas, 2026-12-27,
 * inbox #271): without it a run stays "Queued" with no reason. Read again while Home is open, because
 * no event says that a runner came or went. A failed read says nothing: Account shows it. */
export function RunnerNotice() {
  const [offline, setOffline] = useState<RunnerRow[]>([]);
  useEffect(() => {
    let live = true;
    const read = () =>
      listRunners().then(
        (r) => {
          const mine = r.runners.filter((x) => x.status !== "revoked");
          if (live) setOffline(mine.some((x) => x.online) ? [] : mine);
        },
        () => {},
      );
    read();
    const timer = setInterval(read, EVERY);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  // the live region is there from the start, so that a runner lost later is announced
  return (
    <div role="status" aria-label="Your runners">
      {offline.length > 0 && (
        <Alert className="sp-runner-notice" color="review" variant="light" radius="md" icon={<Icon name="warn" />}>
          <span>
            <strong>{offline.length === 1 ? `Your runner on ${offline[0].host ?? offline[0].id} is offline.` : `Your ${offline.length} runners are offline.`}</strong>{" "}
            New runs wait until {offline.length === 1 ? "it reconnects" : "one reconnects"}.
          </span>
          <Link to="/account">See how to reconnect</Link>
        </Alert>
      )}
    </div>
  );
}
