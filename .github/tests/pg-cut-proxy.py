#!/usr/bin/env python3
"""A local TCP proxy in front of PostgreSQL that cuts one connection at a chosen point (tests only).

  pg-cut-proxy.py <listen port | 0> <server port> <mode>
    mode before-commit : once a client has sent migration text (CREATE/ALTER), cut that connection as soon as the
                         server answers the first statement after it, i.e. in the middle of the transaction
    mode after-commit  : in that connection, let the server run COMMIT, then cut the connection before the COMMIT
                         answer reaches the client (the "lost acknowledgement" case)
    mode after-commit-down : as after-commit, and from then on every new connection is refused (the database stays
                         unreachable for the job)
Every other connection (the read-only checks) is forwarded untouched. Plain TCP only: the client must use
sslmode=disable (the TLS path is tested elsewhere).

A3 (8 Dec): listen port 0 = the operating system picks a free port (no collision with a port already in use); the
first line printed is "proxy <actual port> -> <server port> (<mode>)" ONLY once it is listening, so the caller can wait
for readiness. A bind failure prints "bind-failed: <reason>" and exits 3. Every connection is logged with a time,
an id, whether it was armed (saw migration text), the cut, and the bytes each way, so a failed run can be replayed.
"""
import asyncio
import sys
import time

LISTEN, SERVER, MODE = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
MIGRATION = (b"CREATE ", b"ALTER ", b"create ", b"alter ")
COMMIT_DONE = b"C\x00\x00\x00\x0bCOMMIT\x00"     # CommandComplete "COMMIT"
T0 = time.monotonic()
SEQ = [0]


def log(msg):
    print(f"{time.monotonic() - T0:8.3f} {msg}", flush=True)


async def pipe_client_to_server(reader, writer, state):
    while data := await reader.read(65536):
        state["c2s"] += len(data)
        if not state.get("armed") and any(m in data for m in MIGRATION):
            state["armed"] = True
            log(f"conn {state['id']} armed (migration text sent)")
        writer.write(data)
        await writer.drain()
    writer.close()


async def pipe_server_to_client(reader, writer, state, cut):
    while data := await reader.read(65536):
        state["s2c"] += len(data)
        if state.get("armed"):
            if MODE == "before-commit" and b"C\x00" in data and COMMIT_DONE not in data:
                print("cut: connection dropped in the middle of the transaction", flush=True)
                log(f"conn {state['id']} cut before commit")
                cut()
                return
            if MODE.startswith("after-commit") and COMMIT_DONE in data:
                print("cut: COMMIT ran on the server; its answer was dropped", flush=True)
                log(f"conn {state['id']} cut after commit")
                cut()
                return
        writer.write(data)
        await writer.drain()
    writer.close()


DOWN = []


async def handle(creader, cwriter):
    SEQ[0] += 1
    state = {"id": SEQ[0], "c2s": 0, "s2c": 0}
    if DOWN:
        log(f"conn {state['id']} refused (database down after the cut)")
        cwriter.transport.abort()
        return
    log(f"conn {state['id']} open")
    try:
        sreader, swriter = await asyncio.open_connection("127.0.0.1", SERVER)
    except OSError as e:
        log(f"conn {state['id']} server unreachable: {e}")
        cwriter.transport.abort()
        return

    def cut():
        if MODE == "after-commit-down":
            DOWN.append(True)
        cwriter.transport.abort()
        if MODE == "before-commit":
            swriter.transport.abort()      # the server sees the client vanish mid-transaction and rolls back
    await asyncio.gather(pipe_client_to_server(creader, swriter, state),
                         pipe_server_to_client(sreader, cwriter, state, cut), return_exceptions=True)
    log(f"conn {state['id']} closed armed={bool(state.get('armed'))} c2s={state['c2s']} s2c={state['s2c']}")


async def main():
    try:
        server = await asyncio.start_server(handle, "127.0.0.1", LISTEN)
    except OSError as e:
        print(f"bind-failed: {e}", flush=True)
        sys.exit(3)
    port = server.sockets[0].getsockname()[1]
    print(f"proxy {port} -> {SERVER} ({MODE})", flush=True)
    async with server:
        await server.serve_forever()

asyncio.run(main())
