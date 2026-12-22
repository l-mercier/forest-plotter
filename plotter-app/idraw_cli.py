#!/usr/bin/env python3
"""Launcher for the official iDraw 2 Inkscape driver, headless.

Fixes a macOS 26 + CH9102 USB quirk: reads right after opening the serial
port drop characters, which makes the driver's "DrawCore" probe fail
("Failed to connect to iDraw2"). We patch pyserial's open() to settle 300 ms,
then run the untouched extension exactly as Inkscape would.

Usage: python3 idraw_cli.py [driver options] file.svg
Driver lives in the Inkscape user extensions folder (idraw2_0_control.py).
"""
import os
import runpy
import sys
import time

EXT = os.path.expanduser(
    '~/Library/Application Support/org.inkscape.Inkscape/config/inkscape/extensions')
sys.path.insert(0, EXT)
sys.path.append(os.path.join(EXT, 'idraw_deps'))  # append: its lxml stub must not shadow the real one

import serial  # bundled with the extension (idraw_deps)

_open = serial.Serial.open
def _patched_open(self):
    _open(self)
    time.sleep(0.3)   # let the CH9102 settle before first read
serial.Serial.open = _patched_open

os.chdir(EXT)
script = os.path.join(EXT, 'idraw2_0_control.py')
sys.argv = [script] + sys.argv[1:]
runpy.run_path(script, run_name='__main__')
