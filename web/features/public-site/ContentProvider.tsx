"use client";
import { createContext, useContext } from "react";
import type { SiteContent } from "./content";
const Context = createContext<SiteContent | null>(null);
export function ContentProvider({
  content,
  children,
}: {
  content: SiteContent;
  children: React.ReactNode;
}) {
  return <Context.Provider value={content}>{children}</Context.Provider>;
}
export function useSiteContent() {
  const value = useContext(Context);
  if (!value) throw Error("Missing content provider");
  return value;
}
