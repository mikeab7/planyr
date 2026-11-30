/* NameNoticeHost — the one visible surface for a rejected/failed rename (LOUD-FAILURE). Mounted
 * once in Shell; every rename entry point announces through `announceNameNotice`. */
import { useEffect, useState } from "react";
import FloatingNotice from "../ui/FloatingNotice.jsx";
import NoticeCard from "../ui/NoticeCard.jsx";
import { subscribeNameNotices } from "./nameCore.js";

export default function NameNoticeHost() {
  const [note, setNote] = useState(null);
  useEffect(() => subscribeNameNotices((n) => setNote(n)), []);
  useEffect(() => {
    if (!note) return undefined;
    const t = setTimeout(() => setNote(null), 7000);
    return () => clearTimeout(t);
  }, [note]);
  if (!note) return null;
  return (
    <FloatingNotice testId="name-notice">
      {/* The shared banner look (NoticeCard, owner pick "B: Panel card", 2026-11-30). */}
      <NoticeCard role="alert" kind="error" title={note.message} onDismiss={() => setNote(null)} />
    </FloatingNotice>
  );
}
