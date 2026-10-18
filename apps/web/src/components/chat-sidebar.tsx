"use client";

// Stable public entry point. The container keeps chat orchestration isolated
// from callers while the existing hooks own sessions and stream state.
export { ChatSidebar } from "./chat-sidebar-container";
