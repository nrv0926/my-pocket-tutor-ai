"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import ChildProfileForm from "@/components/ChildProfileForm";
import { createChildAction } from "@/lib/actions/children";
import { COULD_NOT_REACH } from "@/lib/actionResult";
import type { Role } from "@/types/child";

export default function NewChildClient({
  role,
  allowClass = false,
}: {
  role: Role | null;
  allowClass?: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      {error && (
        <div className="mb-4 rounded-xl border border-pop-night bg-pop-tangerine p-3 text-sm text-pop-night">
          {error}
        </div>
      )}

      <ChildProfileForm
        role={role}
        allowClass={allowClass}
        onSubmit={async (data) => {
          setError(null);
          try {
            const res = await createChildAction(data);
            if (!res.ok) return setError(res.error);
            // A brand-new profile has no progress to show. Send them to
            // the doors instead of an empty chart.
            router.push(`/start?child=${res.data.id}`);
            router.refresh();
          } catch {
            setError(COULD_NOT_REACH);
          }
        }}
      />
    </>
  );
}
