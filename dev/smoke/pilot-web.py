"""The pilots' path, walked in the web pages (docs/research/pilot-path-2026-12-25.md, "Web pages").

The server, sessions and runner are those of `pilot-rehearsal.py`; the user is a headless Chromium
holding an invited user's session cookie, and the runner is started from the command that the
Account page shows. Each step passes or fails on what the page shows. It needs a built `web/dist`,
`nextflow`, Java, tmux, the network and the Playwright browsers already installed:

    uv run -q --no-project --python .venv/bin/python --with playwright==1.66.1 \\
        dev/smoke/pilot-web.py [--shots DIR] [--keep]

On macOS the run itself does not succeed (a runner needs Linux): the pages are judged, not the run.
"""
# a script of checks that starts its own processes
# ruff: noqa: S101, S603, S607

import argparse
import importlib.util
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

# the rehearsal's file name has a hyphen: no import statement can name it
_spec = importlib.util.spec_from_file_location(  # noqa: TID251
    "pilot_rehearsal", Path(__file__).with_name("pilot-rehearsal.py")
)
assert _spec and _spec.loader
rehearsal = importlib.util.module_from_spec(_spec)
sys.modules["pilot_rehearsal"] = rehearsal
_spec.loader.exec_module(rehearsal)

WAIT = 30_000  # ms
NEXT = re.compile(r"^(Next: .*|Launch)$")
OFFLINE = re.compile(r"runner.{0,40}(offline|not connected)|no runner", re.I)


def walk(server: Any, shots: Path | None, results: list[tuple[str, str]]) -> None:
    from playwright.sync_api import expect, sync_playwright

    principal = server.invite(rehearsal.EMAIL)
    api = server.browser(principal)
    runner: subprocess.Popen[bytes] | None = None
    run_url = ""
    offered = ""

    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 1440, "height": 1000})
        context.set_default_timeout(WAIT)
        name, value = server.mint(principal)
        context.add_cookies([{"name": name, "value": value, "url": server.origin}])
        page = context.new_page()
        main = page.locator("main")

        def go(path: str) -> None:
            page.goto(server.origin + path, wait_until="domcontentloaded")
            page.wait_for_load_state("networkidle")

        def step(what: str, check: Callable[[], str | None]) -> None:
            try:
                note = check() or ""
                results.append((what, ""))
                print(f"ok   {what}" + (f" ({note})" if note else ""), flush=True)
            except Exception as exc:  # each step is judged alone
                lines = [line.strip() for line in str(exc).strip().splitlines() if line.strip()]
                cause = " ".join(lines[:3])[:300] or type(exc).__name__
                results.append((what, cause))
                text = " | ".join(main.inner_text().split("\n")) if main.count() else ""
                print(f"FAIL {what}: {cause}\n     page: {text[:900]}", flush=True)
            if shots:
                page.screenshot(path=shots / f"{len(results):02d}.png")

        def home() -> None:
            go("/")
            expect(page.get_by_role("link", name="Account")).to_be_visible()
            expect(page.get_by_role("link", name="Administration")).to_have_count(0)
            expect(page.get_by_role("alert")).to_have_count(0)

        def command() -> None:
            nonlocal runner
            page.get_by_role("link", name="Account").click()
            page.get_by_role("button", name="Get the command").click()
            shown = page.locator("code").filter(has_text="SPECTIO_RUNNER_TOKEN").inner_text()
            found = re.fullmatch(r"SPECTIO_RUNNER_TOKEN=(\S+) spectio runner connect (\S+)", shown)
            assert found, "the command shown does not have the documented form"
            assert found[2] == server.origin, f"the command names another server: {found[2]}"
            runner = rehearsal.start_runner(server, found[1])

        def listed() -> None:
            def connected() -> bool:
                assert runner is not None and runner.poll() is None, "the runner process ended"
                return any(r["online"] for r in api.get("/api/v1/runners").json()["runners"])

            rehearsal.wait("runner", 90, connected)
            # the page as the user left it: no reload
            expect(page.get_by_role("region", name="Connect a runner")).to_contain_text(
                re.compile(r"\bonline\b", re.I)
            )

        def pipeline() -> None:
            page.get_by_role("link", name="Launch", exact=True).first.click()
            box = page.locator("#launch-location")
            if not box.is_visible():
                page.get_by_role("button", name=re.compile("Path or Git repository")).click()
            box.fill(rehearsal.PIPELINE)
            revision = page.get_by_role("combobox", name="Revision").or_(
                page.get_by_role("textbox", name="Revision")
            )
            revision.fill("master")
            revision.press("Tab")
            page.get_by_role("button", name="Load", exact=True).click()
            page.wait_for_load_state("networkidle")
            page.get_by_role("button", name="Next: inputs").click()
            expect(page).to_have_url(re.compile(r"/launch/inputs"))

        def compute() -> str:
            nonlocal offered
            for name in ("Next: parameters", "Next: where it runs"):
                page.get_by_role("button", name=name).click()
            names = [c["label"] or c["name"] for c in api.get("/api/v1/computes").json()["items"]]
            assert names, "the server offers no compute"
            for name in names:
                expect(main).to_contain_text(name)
            offered = ", ".join(names)
            return offered

        def accepted() -> None:
            nonlocal run_url
            page.get_by_role("button", name="Next: review").click()
            page.get_by_role("button", name="Launch", exact=True).click()
            expect(page).to_have_url(re.compile(r"/runs/run_"))
            run_url = page.url.split("?")[0].removeprefix(server.origin)

        def opens() -> str:
            assert run_url, "no run was launched"
            go(run_url)
            expect(page.get_by_role("tab", name=re.compile("^Logs"))).to_be_visible()
            expect(page.get_by_role("alert").filter(has_text="page failed")).to_have_count(0)
            return " | ".join(main.inner_text().split("\n"))[:300]

        def tab(name: str, key: str) -> str:
            assert run_url, "no run was launched"
            go(f"{run_url}?tab={key}")
            expect(page.get_by_role("tab", name=re.compile(f"^{name}"))).to_be_visible()
            panel = page.get_by_role("tabpanel").first
            page.wait_for_timeout(3000)  # the file reads go through the runner
            text = " | ".join(panel.inner_text().split("\n")).strip()
            assert len(text) > 15, f"the tab is empty: {text!r}"
            assert not re.search(r"Failed to fetch|\b50\d\b|\[object", text), text[:200]
            return text[:250]

        def offline(path: str) -> str:
            go(path)
            page.wait_for_timeout(3000)
            text = " | ".join(main.inner_text().split("\n"))
            found = OFFLINE.search(text)
            assert found, "the page does not say that the runner is offline"
            return text[max(0, found.start() - 80) : found.end() + 80]

        step("home as a plain user", home)
        step("Account gives the connect command", command)
        step("the runner is listed online", listed)
        step("Launch takes the Git URL", pipeline)
        step("the compute is offered", compute)
        step("the launch is accepted", accepted)
        step("the run page opens", opens)
        step("the log tab shows content or a message", lambda: tab("Logs", "logs"))
        step("the task tab shows content or a message", lambda: tab("Tasks", "tasks"))

        if run_url:  # so that no head outlives the runner
            api.post(f"/api/v1/runs/{run_url.rsplit('/', 1)[1]}:cancel", json={})
            page.wait_for_timeout(8000)
        rehearsal.stop_runner(runner)
        rehearsal.wait(
            "runner offline",
            120,
            lambda: not any(r["online"] for r in api.get("/api/v1/runners").json()["runners"]),
        )
        step("runner stopped: Home says offline", lambda: offline("/"))
        step("runner stopped: Account says offline", lambda: offline("/account"))
        step("runner stopped: the log tab says offline", lambda: offline(f"{run_url}?tab=logs"))
        step(
            "runner stopped: the results tab says offline",
            lambda: offline(f"{run_url}?tab=results"),
        )
        step("runner stopped: Launch says offline", lambda: offline("/launch/where"))
        browser.close()

    if run_url and shutil.which("tmux"):  # the head's session, should the cancel miss it
        subprocess.run(
            ["tmux", "kill-session", "-t", f"=spectio-{run_url.rsplit('/', 1)[1]}"],
            capture_output=True,
            timeout=10,
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--shots", type=Path, help="write one capture per step here")
    parser.add_argument("--keep", action="store_true", help="leave the folders")
    args = parser.parse_args()
    if shutil.which("nextflow") is None:
        print("nextflow is not on PATH")
        return 2
    if args.shots:
        args.shots = args.shots.absolute()
        args.shots.mkdir(parents=True, exist_ok=True)
    # the server takes its own HOME: the browsers stay where the caller's Playwright put them
    cache = "Library/Caches" if sys.platform == "darwin" else ".cache"
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", str(Path.home() / cache / "ms-playwright"))
    root = Path(tempfile.mkdtemp(prefix="spectio-web-")).resolve()
    node = Path(tempfile.mkdtemp(prefix="spectio-node-", dir="/tmp")).resolve()
    results: list[tuple[str, str]] = []
    try:
        with rehearsal.central_server(root, node) as server:
            walk(server, args.shots, results)
    finally:
        log = root / "runner.log"
        if log.exists() and any(cause for _, cause in results):
            print("--- runner log, last lines ---")
            print("\n".join(log.read_text(errors="replace").splitlines()[-12:]))
        shutil.rmtree(node, ignore_errors=True)
        if args.keep:
            print(f"kept: {root}")
        else:
            shutil.rmtree(root, ignore_errors=True)
    passed = sum(1 for _, cause in results if not cause)
    print(f"Web walk: {passed}/{len(results)} steps")
    return 0 if results and passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
