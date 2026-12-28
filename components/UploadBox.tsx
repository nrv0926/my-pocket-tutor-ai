"use client";

import { useState } from "react";
import PrivacyWarning from "./PrivacyWarning";

/**
 * Collects the file and the privacy confirmation. The sending is done by the
 * page that uses it (app/upload/UploadClient.tsx).
 */
export default function UploadBox({
  onFileReady,
}: {
  onFileReady?: (file: File) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  return (
    <div className="space-y-4">
      <PrivacyWarning onConfirm={setConfirmed} />

      <div
        className={[
          "rounded-2xl border-2 border-dashed p-5 text-center transition",
          confirmed ? "border-pop-night bg-pop-cyan" : "border-pop-night bg-pop-cream opacity-60",
        ].join(" ")}
      >
        <p className="font-display text-lg text-pop-night">
          {file ? `Selected: ${file.name}` : "Take a photo or choose a file"}
        </p>
        <p className="mt-1 text-sm text-pop-night/60">
          PNG, JPG, WEBP, PDF, or TXT · up to 10&nbsp;MB
        </p>
        <label
          className={[
            "mt-4 inline-flex min-h-[48px] cursor-pointer items-center rounded-full px-6 py-2 text-sm font-semibold",
            confirmed
              ? "bg-pop-pink text-pop-night hover:bg-pop-yellow"
              : "cursor-not-allowed bg-pop-night/25 text-pop-night/60",
          ].join(" ")}
        >
          {file ? "Choose a different one" : "Choose"}
          <input
            type="file"
            className="hidden"
            disabled={!confirmed}
            accept="image/png,image/jpeg,image/webp,application/pdf,text/plain"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f) onFileReady?.(f);
            }}
          />
        </label>
        {!confirmed && (
          <p className="mt-3 text-sm font-medium text-pop-night">Tick the box above first.</p>
        )}
      </div>

      <p className="text-xs text-pop-night/60">
        Your file goes straight to private storage and is deleted as soon as
        the plan is written. See our <a className="underline" href="/privacy">privacy promise</a>.
      </p>
    </div>
  );
}
