"use client";

import type { ReactNode } from "react";

import { PageTransition } from "@/components/page-transition";
import { UserAvatar } from "@/components/user-avatar";

export default function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="relative h-full">
      {/* Top-right user avatar */}
      <div className="absolute right-4 top-3 z-10">
        <UserAvatar />
      </div>
      <PageTransition>{children}</PageTransition>
    </div>
  );
}
