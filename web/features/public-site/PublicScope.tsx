"use client";
import { createContext, useContext, type ReactNode } from "react";
import { scopedHref, type Brand } from "./brands";
const Scope=createContext<Brand|null>(null);
export function PublicScope({brand,children}:{brand:Brand;children:ReactNode}) {return <Scope.Provider value={brand}>{children}</Scope.Provider>}
export function usePublicHref(){const brand=useContext(Scope);return (href:string)=>brand?scopedHref(brand,href):href}

export function usePublicBrand(){return useContext(Scope)}
