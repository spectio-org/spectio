"""Egress proxy for the student sandbox: HTTP CONNECT to an allow-list only, everything logged."""
import socket, sys, threading, time

ALLOW = {("refract.embl.de", 443)}


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def pipe(a, b):
    try:
        while data := a.recv(65536):
            b.sendall(data)
    except OSError:
        pass
    finally:
        for s in (a, b):
            try: s.shutdown(socket.SHUT_RDWR)
            except OSError: pass


def handle(c):
    try:
        head = c.recv(8192).decode("latin-1")
        method, target = head.split()[:2]
        host, _, port = target.rpartition(":")
        if method != "CONNECT" or (host, int(port or 0)) not in ALLOW:
            log(f"DENY {method} {target}")
            c.sendall(b"HTTP/1.1 403 Forbidden\r\n\r\n"); c.close(); return
        up = socket.create_connection((host, int(port)), timeout=30)
        log(f"ALLOW CONNECT {target}")
        c.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
        threading.Thread(target=pipe, args=(c, up), daemon=True).start()
        pipe(up, c)
    except Exception as e:
        log(f"ERROR {e!r}"); c.close()


srv = socket.create_server(("0.0.0.0", int(sys.argv[1]) if len(sys.argv) > 1 else 3128))
log("egress proxy up, allow " + ", ".join(f"{h}:{p}" for h, p in ALLOW))
while True:
    conn, _ = srv.accept()
    threading.Thread(target=handle, args=(conn,), daemon=True).start()
