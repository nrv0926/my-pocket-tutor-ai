"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import ChildProfileForm from "@/components/ChildProfileForm";
import { updateChildAction } from "@/lib/actions/children";
import { COULD_NOT_REACH } from "@/lib/actionResult";
import type { ChildInput, Role } from "@/types/child";

export default function EditChildClient({
  childId,
  role,
  initial,
}: {
  childId: string;
  role: Role | null;
  initial: ChildInput;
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
        initial={initial}
        onSubmit={async (data) => {
          setError(null);
          try {
            const res = await updateChildAction({ childId, ...data });
            if (!res.ok) return setError(res.error);
            router.push("/dashboard");
            router.refresh();
          } catch {
            setError(COULD_NOT_REACH);
          }
        }}
      />
    </>
  );
}
