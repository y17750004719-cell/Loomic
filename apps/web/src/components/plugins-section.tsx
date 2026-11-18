"use client";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import {
  type AddonSettings,
  fetchAddonSettings,
  updateAddonSettings,
} from "@/lib/provider-settings-api";
import { useEffect, useState } from "react";

export function PluginsSection() {
  const { session } = useAuth();
  const token = session?.access_token;
  const [addons, setAddons] = useState<AddonSettings[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry starts a new request with the same token.
  useEffect(() => {
    if (!token) return;
    let current = true;
    setLoading(true);
    setError(null);
    fetchAddonSettings(token)
      .then((result) => {
        if (current) setAddons(result.addons);
      })
      .catch((reason) => {
        if (current)
          setError(
            reason instanceof Error
              ? reason.message
              : "Failed to load plugins.",
          );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [token, retry]);

  async function toggle(addon: AddonSettings) {
    if (!token || saving) return;
    setSaving(addon.id);
    setError(null);
    setMessage("");
    try {
      const result = await updateAddonSettings(token, addon.id, !addon.enabled);
      setAddons(result.addons);
      setMessage(
        `${addon.displayName} ${addon.enabled ? "disabled" : "enabled"}.`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Failed to save plugin settings.",
      );
    } finally {
      setSaving(null);
    }
  }

  return (
    <section aria-labelledby="plugins-heading">
      <h2 id="plugins-heading" className="text-lg font-semibold">
        Plugins
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Installed plugins are enabled by default. Configure their models in
        Providers.
      </p>
      <p className="mt-3 text-sm text-muted-foreground">
        Disabling a plugin removes its providers and models. Saved configuration
        is kept, and queued tasks continue.
      </p>
      {error && (
        <div
          role="alert"
          className="mt-5 flex flex-wrap items-center gap-3 text-sm text-destructive"
        >
          <p>{error}</p>
          {!addons && !loading && (
            <Button
              variant="outline"
              onClick={() => setRetry((value) => value + 1)}
            >
              Retry
            </Button>
          )}
        </div>
      )}
      {loading ? (
        <output className="mt-5 block text-sm text-muted-foreground">
          Loading plugins...
        </output>
      ) : addons?.length === 0 ? (
        <p className="mt-5 text-sm text-muted-foreground">
          No plugins installed.
        </p>
      ) : addons ? (
        <ul className="mt-5 divide-y divide-border border-y border-border">
          {addons.map((addon) => (
            <li
              key={addon.id}
              className="flex items-center justify-between gap-4 py-5"
            >
              <div className="min-w-0">
                <h3 className="break-words text-sm font-medium">
                  {addon.displayName}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {addon.extensions.includes("provider")
                    ? "Provider plugin"
                    : "Canvas plugin"}{" "}
                  · v{addon.version}
                </p>
                <p
                  id={`plugin-${addon.id}-status`}
                  className="mt-2 text-xs text-muted-foreground"
                >
                  {saving === addon.id
                    ? "Saving..."
                    : addon.enabled
                      ? "Enabled"
                      : "Disabled"}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-label={`Enable ${addon.displayName}`}
                aria-checked={addon.enabled}
                aria-describedby={`plugin-${addon.id}-status`}
                disabled={saving !== null}
                onClick={() => void toggle(addon)}
                className="group flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-50"
              >
                <span
                  className={`inline-flex h-6 w-11 items-center rounded-full p-1 transition-colors ${addon.enabled ? "bg-primary" : "bg-muted"}`}
                >
                  <span
                    className={`size-4 rounded-full shadow-sm transition-transform motion-reduce:transition-none ${addon.enabled ? "translate-x-5 bg-primary-foreground" : "translate-x-0 bg-foreground"}`}
                  />
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <output className="mt-3 block text-sm text-muted-foreground">
        {saving ? "Saving plugin settings..." : message}
      </output>
    </section>
  );
}
