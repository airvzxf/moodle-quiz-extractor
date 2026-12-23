#!/usr/bin/env python3
"""Reads the browser window through accessibility (AT-SPI), like a screen reader.

Usage: atspi.py            prints a JSON list of the visible elements
       atspi.py --pages    also includes the content of the web pages

Each element has its role, id, class, nearest container with an id, name, text
and position on the screen. This is how the test
finds the icon of the extension and reads its popup without privileged access to
the browser. The content of http(s) pages is left out by default: it is big, and
the test already reads it through the debugging protocol.
"""
import json
import sys
import warnings

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib  # noqa: E402

# PyGObject marks as deprecated the only function that gives the URL of the document.
warnings.filterwarnings("ignore", category=DeprecationWarning)

WITH_PAGES = "--pages" in sys.argv[1:]
EXTENSION_PAGES = ("moz-extension://", "chrome-extension://")


def own_text(node):
    """The text of the element itself, without the gaps (U+FFFC) of its children."""
    try:
        if "Text" not in node.get_interfaces():
            return ""
        count = Atspi.Text.get_character_count(node)
        text = Atspi.Text.get_text(node, 0, count) if count > 0 else ""
        return text.replace("\ufffc", "").strip()
    except GLib.Error:
        return ""


def doc_url(node):
    """URL of the document: Gecko calls it DocURL and Chromium, URI."""
    for name in ("DocURL", "URI"):
        try:
            url = Atspi.Document.get_document_attribute_value(node, name)
        except GLib.Error:
            url = ""
        if url:
            return url
    return ""


def attributes(node):
    """Attributes of the element: HTML id and, in Chromium, class of its interface."""
    try:
        return node.get_attributes() or {}
    except GLib.Error:
        return {}


def walk(node, url, within, out):
    try:
        states = node.get_state_set()
        showing = states.contains(Atspi.StateType.SHOWING)
        # What is hidden is left out, except in the pages of the extension: there
        # it matters to know what is out of view and needs scrolling.
        if not showing and not url.startswith(EXTENSION_PAGES):
            return
        role = node.get_role_name()
        if role == "document web":
            url = doc_url(node)
            if url.startswith("http") and not WITH_PAGES:
                return
        attrs = attributes(node)
        node_id = attrs.get("id", "")
        box = node.get_extents(Atspi.CoordType.SCREEN)
        out.append(
            {
                "role": role,
                "id": node_id,
                "class": attrs.get("class", ""),
                "within": within,
                "name": node.get_name() or "",
                "text": own_text(node),
                "url": url,
                "checked": states.contains(Atspi.StateType.CHECKED),
                "focused": states.contains(Atspi.StateType.FOCUSED),
                "showing": showing,
                "x": box.x,
                "y": box.y,
                "width": box.width,
                "height": box.height,
            }
        )
        for i in range(node.get_child_count()):
            child = node.get_child_at_index(i)
            if child is not None:
                walk(child, url, node_id or within, out)
    except GLib.Error:
        # The element disappeared while it was being read (for example, a menu
        # that closes): it is left out and the test reads again.
        return


def main():
    out = []
    desktop = Atspi.get_desktop(0)
    for i in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(i)
        if app is None:
            continue
        for j in range(app.get_child_count()):
            window = app.get_child_at_index(j)
            if window is not None:
                walk(window, "", "", out)
    json.dump(out, sys.stdout, ensure_ascii=False)


main()
