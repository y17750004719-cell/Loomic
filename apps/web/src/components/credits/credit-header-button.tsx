"use client";

import { useAuth } from "@/lib/auth-context";
import { CreditBalance } from "./credit-balance";

export function CreditHeaderButton() {
  const { user } = useAuth();
  const name =
    user?.user_metadata?.display_name ??
    user?.email?.split("@")[0] ??
    "User";
  const avatarUrl = user?.user_metadata?.avatar_url;
  return (
    <div className="flex items-center gap-2">
      <CreditBalance compact={false} />
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt={name}
          className="h-8 w-8 rounded-full border border-border object-cover"
        />
      ) : (
        <div
          title={name}
          className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-muted text-xs font-medium text-muted-foreground"
        >
          {name.charAt(0).toUpperCase()}
        </div>
      )}
    </div>
  );
}
