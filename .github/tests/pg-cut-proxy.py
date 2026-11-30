#!/usr/bin/env python3
"""A local TCP proxy in front of PostgreSQL that cuts one connection at a chosen point (tests only).

  pg-cut-proxy.py <listen port> <server port> <mode>
    mode before-commit : once a client has sent migration text (CREATE/ALTER), cut that connection as soon as the
                         server answers the first statement after it, i.e. in the middle of the transaction
    mode after-commit  : in that connection, let the server run COMMIT, then cut the connection before the COMMIT
                         answer reaches the client (the "lost acknowledgement" case)
    mode after-commit-down : as after-commit, and from then on every new connection is refused (the database stays
                         unreachable for the job)
Every other connection (the read-only checks) is forwarded untouched. Prints one line per cut. Plain TCP only:
the client must use sslmode=disable (the TLS path is tested elsewhere).
"""
import asyncio
import sys

LISTEN, SERVER, MODE = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
MIGRATION = (b"CREATE ", b"ALTER ", b"create ", b"alter ")
COMMIT_DONE = b"C\x00\x00\x00\x0bCOMMIT\x00"     # CommandComplete "COMMIT"


async def pipe_client_to_server(reader, writer, state):
    while data := await reader.read(65536):
        if any(m in data for m in MIGRATION):
            state["armed"] = True
        writer.write(data)
        await writer.drain()
    writer.close()


async def pipe_server_to_client(reader, writer, state, cut):
    while data := await reader.read(65536):
        if state.get("armed"):
            if MODE == "before-commit" and b"C\x00" in data and COMMIT_DONE not in data:
                print("cut: connection dropped in the middle of the transaction", flush=True)
                cut()
                return
            if MODE.startswith("after-commit") and COMMIT_DONE in data:
                print("cut: COMMIT ran on the server; its answer was dropped", flush=True)
                cut()
                return
        writer.write(data)
        await writer.drain()
    writer.close()


DOWN = []


async def handle(creader, cwriter):
    if DOWN:
        cwriter.transport.abort()
        return
    sreader, swriter = await asyncio.open_connection("127.0.0.1", SERVER)
    state = {}

    def cut():
        if MODE == "after-commit-down":
            DOWN.append(True)
        cwriter.transport.abort()
        if MODE == "before-commit":
            swriter.transport.abort()      # the server sees the client vanish mid-transaction and rolls back
    await asyncio.gather(pipe_client_to_server(creader, swriter, state),
                         pipe_server_to_client(sreader, cwriter, state, cut), return_exceptions=True)


async def main():
    server = await asyncio.start_server(handle, "127.0.0.1", LISTEN)
    print(f"proxy {LISTEN} -> {SERVER} ({MODE})", flush=True)
    async with server:
        await server.serve_forever()

asyncio.run(main())
