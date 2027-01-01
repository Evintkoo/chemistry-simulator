"""Starts short-lived processes under the uid given, without end: a slot that cannot be proven empty."""
import os
import signal
import sys
import time

signal.signal(signal.SIGCHLD, signal.SIG_IGN)  # the kernel reaps them
uid = int(sys.argv[1])
while True:
    if os.fork() == 0:
        os.setgid(uid)
        os.setuid(uid)
        time.sleep(0.02)
        os._exit(0)
    time.sleep(0.001)
