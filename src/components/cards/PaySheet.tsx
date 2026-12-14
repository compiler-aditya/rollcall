"use client";

import { Copy, Smartphone } from "lucide-react";
import qrcode from "qrcode-generator";
import { useMemo } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { money, upiLink } from "@/lib/money";
import { useGroup } from "@/lib/store";
import type { Member } from "@/lib/types";

/** A QR code as one SVG path, drawn from the code's grid of dark squares. */
function QrCode({ value, label }: { value: string; label: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    let d = "";
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`;
      }
    }
    return { size: count, path: d };
  }, [value]);

  return (
    <svg
      viewBox={`-2 -2 ${size + 4} ${size + 4}`}
      role="img"
      aria-label={label}
      className="h-48 w-48 rounded-xl border-[1.5px] border-ink bg-white"
      shapeRendering="crispEdges"
    >
      <path d={path} fill="#1d1b18" />
    </svg>
  );
}

/**
 * Pay someone in the group by UPI. Rollcall never moves money: this only hands
 * the amount and the person's UPI ID to a UPI app, where the payer checks it
 * and confirms. Three ways in, because UPI apps differ in what they accept:
 * open the app from here, scan the code with another phone, or copy the ID.
 */
export function PaySheet({
  to,
  cents,
  note,
  onClose,
}: {
  to: Member;
  cents: number;
  note: string;
  onClose: () => void;
}) {
  const { toast } = useGroup();
  const amount = money(cents, "INR");

  if (!to.upi) {
    return (
      <Sheet title={`Pay ${to.short}`} onClose={onClose}>
        <p className="font-display text-4xl font-extrabold tabular-nums">{amount}</p>
        <p className="mt-3 text-sm">
          {to.short} hasn&apos;t added a UPI ID yet. Ask them to open <b>Group settings</b> from the group&apos;s name at
          the top and add it. Then this button can open your UPI app.
        </p>
      </Sheet>
    );
  }

  const link = upiLink({ upi: to.upi, name: to.name }, cents, note);
  const copy = () =>
    navigator.clipboard.writeText(to.upi ?? "").then(
      () => toast("UPI ID copied."),
      () => toast("Couldn't copy. Select the UPI ID and copy it by hand."),
    );

  return (
    <Sheet
      title={`Pay ${to.short}`}
      onClose={onClose}
      footer={
        <a href={link} className="btn btn-primary btn-lg w-full">
          <Smartphone className="h-4 w-4" aria-hidden="true" />
          Open my UPI app
        </a>
      }
    >
      <p className="font-display text-4xl font-extrabold tabular-nums">{amount}</p>
      <p className="mt-1 text-sm text-muted">
        to {to.name} · {note}
      </p>

      <div className="mt-4 flex items-center gap-2 rounded-xl border-[1.5px] border-ink bg-white px-3 py-2">
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-muted">UPI ID</span>
          <span className="block select-all break-all font-mono text-sm">{to.upi}</span>
        </span>
        <button type="button" className="btn btn-sm btn-ghost shrink-0" onClick={copy}>
          <Copy className="h-4 w-4" aria-hidden="true" />
          Copy
        </button>
      </div>

      <div className="mt-4 flex flex-col items-center">
        <QrCode value={link} label={`UPI code to pay ${to.name} ${amount}`} />
        <p className="mt-2 text-center text-xs text-muted">Or scan this with any UPI app on another phone.</p>
      </div>

      <p className="mt-4 text-sm text-muted">
        You confirm the payment in your UPI app. Some apps refuse payments started from a web page. If yours does, scan
        the code or paste the UPI ID. Check the name before you pay.
      </p>
    </Sheet>
  );
}
