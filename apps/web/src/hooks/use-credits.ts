"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@/lib/auth-context";
import { fetchProviderBalance } from "@/lib/credits-api";

export function useCredits() {
  const { session } = useAuth();
  const tokenRef = useRef(session?.access_token);
  tokenRef.current = session?.access_token;
  const [balance, setBalance] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!tokenRef.current) return;
    try {
      const result = await fetchProviderBalance(tokenRef.current);
      setBalance(result.balance);
      setError(null);
    } catch (error) {
      setBalance(null);
      setError(error instanceof Error ? error.message : "余额查询失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session?.access_token) {
      void refresh();
    } else {
      setBalance(null);
      setLoading(false);
    }
  }, [session?.access_token, refresh]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [refresh]);

  return { balance, loading, error, refresh };
}
