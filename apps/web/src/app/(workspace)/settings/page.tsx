"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import { AgentSection } from "@/components/agent-section";
import { GenerationModelsSection } from "@/components/generation-models-section";
import { ImageToolsSection } from "@/components/image-tools-section";
import { PluginsSection } from "@/components/plugins-section";
import { ProfileSection } from "@/components/profile-section";
import { ProviderSection } from "@/components/provider-section";
import { AgentAvatarSettingsSection } from "@/components/settings/agent-avatar-settings-section";
import { SettingsSkeleton } from "@/components/skeletons/settings-skeleton";
import { Separator } from "@/components/ui/separator";
import {
  subscribeAgentAvatarChanges,
  writeCachedAgentAvatar,
} from "@/lib/agent-avatar-sync";
import { useAuth } from "@/lib/auth-context";
import {
  fetchModels,
  fetchViewer,
  fetchWorkspaceSettings,
  updateProfile,
  updateWorkspaceSettings,
} from "@/lib/server-api";
import { normalizeAgentAvatarConfig } from "@loomic/shared";

type SettingsTab =
  | "profile"
  | "agent"
  | "providers"
  | "models"
  | "plugins"
  | "tools";

const tabs: Array<{ id: SettingsTab; label: string }> = [
  { id: "profile", label: "Profile" },
  { id: "agent", label: "Agent" },
  { id: "providers", label: "Providers" },
  { id: "models", label: "Models" },
  { id: "tools", label: "Tools" },
  { id: "plugins", label: "Plugins" },
];

function SettingsPageContent() {
  const { session } = useAuth();
  const searchParams = useSearchParams();

  const initialTab = (searchParams.get("tab") as SettingsTab) ?? "profile";
  const [activeTab, setActiveTab] = useState<SettingsTab>(
    tabs.some((t) => t.id === initialTab) ? initialTab : "profile",
  );
  const [profile, setProfile] = useState<{
    displayName: string;
    email: string;
  } | null>(null);
  const [defaultModel, setDefaultModel] = useState<string>("gpt-5.4-mini");
  const [agentAvatar, setAgentAvatar] = useState(() =>
    normalizeAgentAvatarConfig(undefined),
  );
  const [pageLoading, setPageLoading] = useState(true);
  const avatarSequence = useRef(0);
  useEffect(
    () =>
      subscribeAgentAvatarChanges({
        onAvatar: (avatar) => {
          avatarSequence.current++;
          setAgentAvatar(avatar);
        },
      }),
    [],
  );
  const tabRefs = useRef<
    Partial<Record<SettingsTab, HTMLButtonElement | null>>
  >({});

  useEffect(() => {
    if (!pageLoading)
      tabRefs.current[activeTab]?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
  }, [activeTab, pageLoading]);

  // Ref pattern: prevent token refresh from cascading through dependency arrays
  const accessTokenRef = useRef(session?.access_token);
  accessTokenRef.current = session?.access_token;
  const hasInitialized = useRef(false);

  const getToken = useCallback(() => accessTokenRef.current, []);

  const loadData = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    setPageLoading(true);
    const avatarVersion = avatarSequence.current;

    try {
      const [viewer, settings] = await Promise.all([
        fetchViewer(token),
        fetchWorkspaceSettings(token),
      ]);

      setProfile({
        displayName: viewer.profile.displayName,
        email: viewer.profile.email,
      });
      setDefaultModel(settings.settings.defaultModel);
      if (avatarVersion === avatarSequence.current) {
        const avatar = normalizeAgentAvatarConfig(
          settings.settings.agentAvatar,
        );
        setAgentAvatar(avatar);
        writeCachedAgentAvatar(avatar);
      }
    } catch (err) {
      console.warn("Failed to load local settings", err);
    } finally {
      setPageLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    if (hasInitialized.current) return;
    if (!session?.access_token) return;
    hasInitialized.current = true;
    loadData();
  }, [session?.access_token, loadData]);

  const handleProfileSave = useCallback(
    async (displayName: string) => {
      const token = getToken();
      if (!token) return;
      const result = await updateProfile(token, { displayName });
      setProfile({
        displayName: result.profile.displayName,
        email: result.profile.email,
      });
    },
    [getToken],
  );

  const handleAgentSave = useCallback(
    async (model: string) => {
      const token = getToken();
      if (!token) return;
      const result = await updateWorkspaceSettings(token, {
        defaultModel: model,
      });
      setDefaultModel(result.settings.defaultModel);
    },
    [getToken],
  );

  const stableFetchModels = useCallback(
    () => fetchModels(session?.access_token),
    [session?.access_token],
  );

  if (pageLoading) {
    return <SettingsSkeleton />;
  }

  if (!profile)
    return <p role="alert">Unable to load settings. Refresh to try again.</p>;

  return (
    <div className="px-4 py-6 sm:px-6 md:p-8">
      <h1 className="mb-4 text-base font-semibold sm:mb-6 sm:text-lg">
        Settings
      </h1>

      {/* Tab bar -- scrollable on small screens, 44px min touch target */}
      <div className="mb-6 overflow-x-auto sm:mb-8">
        <div className="inline-flex gap-1 rounded-lg bg-muted p-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              ref={(element) => {
                tabRefs.current[tab.id] = element;
              }}
              type="button"
              aria-pressed={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] whitespace-nowrap rounded-md px-4 py-1.5 text-sm transition-colors sm:min-h-0 sm:px-3 ${
                activeTab === tab.id
                  ? "bg-card font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div
        className={
          activeTab === "models"
            ? "max-w-6xl"
            : activeTab === "providers"
              ? "max-w-4xl"
              : activeTab === "agent"
                ? "max-w-3xl"
                : "max-w-xl"
        }
      >
        {activeTab === "profile" ? (
          <ProfileSection
            displayName={profile.displayName}
            email={profile.email}
            onSave={handleProfileSave}
          />
        ) : activeTab === "agent" ? (
          <>
            <AgentSection
              defaultModel={defaultModel}
              onSave={handleAgentSave}
              fetchModels={stableFetchModels}
            />
            <Separator className="my-8" />
          </>
        ) : activeTab === "providers" ? (
          <ProviderSection />
        ) : activeTab === "models" ? (
          <GenerationModelsSection />
        ) : activeTab === "tools" && session?.access_token ? (
          <ImageToolsSection
            token={session.access_token}
            action={searchParams.get("action")}
          />
        ) : activeTab === "plugins" ? (
          <PluginsSection />
        ) : null}
        {session?.access_token && (
          <div hidden={activeTab !== "agent"}>
            <AgentAvatarSettingsSection
              initialConfig={agentAvatar}
              accessToken={session.access_token}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <SettingsPageContent />
    </Suspense>
  );
}
