#!/usr/bin/env python3
"""Lee la ventana del navegador por accesibilidad (AT-SPI), como un lector de pantalla.

Uso: atspi.py            imprime una lista JSON de los elementos visibles
     atspi.py --pages    incluye también el contenido de las páginas web

Cada elemento trae rol, id, clase, contenedor con id más cercano, nombre, texto
y posición en la pantalla. Así la prueba
encuentra el icono de la extensión y lee su popup sin acceso privilegiado al
navegador. El contenido de las páginas http(s) se omite por defecto: es grande
y la prueba ya lo lee por el protocolo de depuración.
"""
import json
import sys
import warnings

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib  # noqa: E402

# PyGObject marca como obsoleta la única función que da la URL del documento.
warnings.filterwarnings("ignore", category=DeprecationWarning)

WITH_PAGES = "--pages" in sys.argv[1:]
EXTENSION_PAGES = ("moz-extension://", "chrome-extension://")


def own_text(node):
    """Texto propio del elemento, sin los huecos (U+FFFC) de sus hijos."""
    try:
        if "Text" not in node.get_interfaces():
            return ""
        count = Atspi.Text.get_character_count(node)
        text = Atspi.Text.get_text(node, 0, count) if count > 0 else ""
        return text.replace("\ufffc", "").strip()
    except GLib.Error:
        return ""


def doc_url(node):
    """URL del documento: Gecko la llama DocURL y Chromium, URI."""
    for name in ("DocURL", "URI"):
        try:
            url = Atspi.Document.get_document_attribute_value(node, name)
        except GLib.Error:
            url = ""
        if url:
            return url
    return ""


def attributes(node):
    """Atributos del elemento: id del HTML y, en Chromium, clase de su interfaz."""
    try:
        return node.get_attributes() or {}
    except GLib.Error:
        return {}


def walk(node, url, within, out):
    try:
        states = node.get_state_set()
        showing = states.contains(Atspi.StateType.SHOWING)
        # Lo que está oculto se omite, salvo en las páginas de la extensión:
        # ahí interesa saber qué quedó fuera de la vista y hay que desplazarse.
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
        # El elemento desapareció mientras se leía (por ejemplo, un menú que
        # se cierra): se omite y la prueba vuelve a leer.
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
