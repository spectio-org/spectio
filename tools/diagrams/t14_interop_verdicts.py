#!/usr/bin/env python3
"""T14 interop: the verdict per integration, in three lanes (Galaxy, Open OnDemand, the end-user API).

Writes docs/assets/diagrams/t14-interop-verdicts_{light,dark}.{svg,png}.

Every verdict comes from docs/progress/T14-interop.md, table "Final verdict per integration"
(note section 10.2): I1 go on one condition; I2 go; I3 no-go; I4 go read only Galaxy to Spectio,
no-go back; I5 go; I6 go with four conditions; I6b no-go; I6c go; I7 go (scopes `runs:launch` and
`runs:read`, opaque `spt_` token, hashed at rest, revocable by lookup). All are recommendations
(assumed, pending Thomas): G2 has no human gate, and a no-go can be reopened.
"""

from __future__ import annotations

from sketch import Box, Sketch, Theme, main_for

W, H = 1600, 980
LANES = (150, 440, 710)  # top of each lane
COL0, COLW = 370, 290


def stamp(s: Sketch, cx: float, cy: float, go: bool, label: str, tilt: float) -> None:
    """A rubber stamp: double border, slightly tilted."""
    t = s.t
    w, h = 132, 44
    col = t.good if go else t.accent
    fill = "done" if go else "problem"
    s.raw(f'<g transform="rotate({tilt} {cx:.1f} {cy:.1f})">')
    s.rect(Box(cx - w / 2, cy - h / 2, w, h, fill), colour=col)
    s.rect(Box(cx - w / 2 + 5, cy - h / 2 + 5, w - 10, h - 10, fill), colour=col, rx=4)
    s.text(cx, cy + 7, label, size=22, weight="bold")
    s.raw("</g>")


def cell(s: Sketch, lane: int, col: int, ident: str, title: str, note: tuple[str, ...],
         stamps: tuple[tuple[bool, str, str], ...], warn: bool = False) -> None:
    x = COL0 + col * COLW
    y = LANES[lane]
    s.text(x, y + 14, ident, size=22, weight="bold", anchor="start")
    s.text(x, y + 40, title, size=14.5, anchor="start")
    sy = y + 84
    for i, (go, label, sub) in enumerate(stamps):
        cx = x + 76
        s.raw("")
        stamp(s, cx, sy, go, label, -5 + 4 * ((col + i) % 3))
        if sub:
            s.text(x + 150, sy + 5, sub, size=13, anchor="start", colour=s.t.dim)
        sy += 62
    ny = sy - 10
    if warn:
        s.warning(x + 10, ny + 4, size=9)
    for i, ln in enumerate(note):
        s.text(x + (28 if warn else 0), ny + 10 + i * 20, ln, size=13.5, anchor="start", colour=s.t.dim)


def build(theme: Theme) -> Sketch:
    s = Sketch(W, H, theme, seed=14)
    t = theme
    s.heading(50, 58, "T14 interop: go or no-go, per integration",
              "three lanes, nine recommendations, none of them changes the product yet")

    # lane bands and pictograms
    for i, top in enumerate(LANES):
        s.line(30, top - 36, W - 30, top - 36, dashed=True, colour=t.muted)

    # 1 -- Galaxy
    b = s.browser(60, LANES[0] - 10, 230, 120)
    for k in range(3):
        s.page(b.x + 22 + k * 66, b.y + 44, 44, 56, fill="input" if k == 0 else "surface", lines=2)
    s.step(175, LANES[0] + 150, 1, "Galaxy")
    cell(s, 0, 0, "I1", "a Galaxy tool launches a run", ("the token never travels", "as a plain tool parameter"),
         ((True, "GO", ""),), warn=True)
    cell(s, 0, 1, "I2", "Spectio publishes into a history", ("as an output sink plugin",), ((True, "GO", ""),))
    cell(s, 0, 2, "I3", "Galaxy as a compute backend", ("Spectio keeps its own runners",), ((False, "NO-GO", ""),))
    cell(s, 0, 3, "I4", "RO-Crate exchange",
         ("read through the shared", "`GalaxyRunCrateSniffer`"),
         ((True, "GO", "read only, from Galaxy"), (False, "NO-GO", "toward Galaxy")))

    # 2 -- Open OnDemand
    s.line(30, LANES[1] - 36, W - 30, LANES[1] - 36, dashed=True, colour=t.muted)
    b = s.browser(60, LANES[1] - 10, 230, 120, url="portal")
    s.link(b.x + 70, b.y + 78, size=26)
    s.page(b.x + 130, b.y + 46, 60, 56, fill="input", lines=3)
    s.step(175, LANES[1] + 150, 2, "Open OnDemand")
    cell(s, 1, 0, "I5", "a link to Spectio from the portal", ("no code needed",), ((True, "GO", ""),))
    cell(s, 1, 1, "I6", "serves a personal Spectio", ("four conditions to meet",), ((True, "GO", ""),), warn=True)
    cell(s, 1, 2, "I6b", "a Passenger app", ("ASGI under Passenger", "is undocumented"), ((False, "NO-GO", ""),))
    cell(s, 1, 3, "I6c", "a UX reference for the G7 boards", ("an input to design, not code",), ((True, "GO", ""),))

    # 3 -- the end-user token and API
    s.line(30, LANES[2] - 36, W - 30, LANES[2] - 36, dashed=True, colour=t.muted)
    s.terminal(60, LANES[2] - 10, 230, 100, ("$ token spt_...", "runs:launch", "runs:read"), size=13)
    s.lock(262, LANES[2] + 118, size=14, fill="done")
    s.step(175, LANES[2] + 150, 3, "end-user token")
    cell(s, 2, 0, "I7", "an API for end users", ("backed by S3", "S1 ran on this token"), ((True, "GO", ""),))
    s.text(COL0 + COLW + 10, LANES[2] + 62, "two scopes, `runs:launch` and `runs:read`", size=15, anchor="start")
    s.text(COL0 + COLW + 10, LANES[2] + 90, "an opaque `spt_` token, hashed at rest", size=15, anchor="start")
    s.text(COL0 + COLW + 10, LANES[2] + 118, "revoked by lookup, polling confirmed first", size=15, anchor="start")

    # legend
    s.text(50, H - 46, "GO and NO-GO are recommendations, pending Thomas; a no-go can be reopened when its reason no longer holds",
           size=13.5, anchor="start", colour=t.dim)
    s.warning(60, H - 20, size=9)
    s.text(78, H - 15, "a condition comes with the go", size=13.5, anchor="start", colour=t.dim)
    s.text(W - 50, H - 14, "source: docs/progress/T14-interop.md, final verdicts (note 10.2)", size=12.5,
           anchor="end", colour=t.dim)
    return s


if __name__ == "__main__":
    main_for(build, "t14-interop-verdicts")
