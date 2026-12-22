import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import type { RunDetail } from "../api";
import { Icon } from "../icons";
import "./review.css";

/** The run page's line about its last gate: it waits, or how it was decided. */
export function GateNotice({ gate }: { gate: NonNullable<RunDetail["gate"]> }) {
  const open = gate.state === "open";
  const word = open ? "Waiting for a review" : gate.verdict === "rejected" ? "Rejected" : gate.verdict === "approved" ? "Approved" : "Not decided";
  return (
    <section className="sp-rv-notice" data-verdict={open ? "open" : (gate.verdict ?? "none")} aria-label="Gate">
      <Icon name="flag" />
      <span className="sp-rv-notice-text">
        <strong>{word}</strong>
        <span>{gate.title}</span>
        {gate.justification && <span className="sp-muted">{gate.justification}</span>}
      </span>
      <Button variant="default" size="xs" renderRoot={(props) => <Link to="/review/$id" params={{ id: gate.id }} {...props} />}>
        {open ? "Review" : "Open the gate"}
      </Button>
    </section>
  );
}
