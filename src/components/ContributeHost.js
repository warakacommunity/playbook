import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom";
import { StructureEditorContent } from "@site/src/components/StructureEditor";

// The Contribute editor is mounted once, here, from src/theme/Root.js, which is
// always present. Buttons anywhere on the site (the right-hand TOC rail on wide
// screens, the phone/tablet button above the article) only ask it to open via
// openContributeEditor(). Mounting it inside the TOC column used to unmount the
// editor, and lose unsaved text, whenever the window dropped below the width at
// which Docusaurus hides that column (e.g. rotating a tablet), and left phones
// with no way to open it at all.

// The in-browser editor signs contributors in through a GitHub OAuth App, and an
// OAuth App permits exactly ONE authorization callback URL. The editor runs on the
// canonical playbook URL or localhost (device flow, no callback). Any other mirror
// hands the contributor off to this URL with ?contribute=1, which auto-opens it.
const EDITOR_ORIGIN = "https://afriplaybook.waraka.org";
const EDITOR_BASE = "";
const OPEN_EVENT = "afriplaybook:open-contribute";

function isEditorHost() {
  if (typeof window === "undefined") return false;
  return (
    window.location.origin === EDITOR_ORIGIN ||
    window.location.hostname === "localhost"
  );
}

/** Opens the editor in place, or hands off to the editor host from a mirror. */
export function openContributeEditor() {
  if (typeof window === "undefined") return;
  if (isEditorHost()) {
    window.dispatchEvent(new Event(OPEN_EVENT));
    return;
  }
  const qs = window.location.search
    ? `${window.location.search}&contribute=1`
    : "?contribute=1";
  window.location.href = `${EDITOR_ORIGIN}${EDITOR_BASE}${window.location.pathname}${qs}`;
}

export default function ContributeHost() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    // Arriving via a hand-off link (…?contribute=1): open automatically.
    if (isEditorHost() && new URLSearchParams(window.location.search).get("contribute") === "1") {
      setOpen(true);
    }
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  if (!open || typeof document === "undefined") return null;
  return ReactDOM.createPortal(
    <StructureEditorContent onClose={() => setOpen(false)} />,
    document.body,
  );
}
