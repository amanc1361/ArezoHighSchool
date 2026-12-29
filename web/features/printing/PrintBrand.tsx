"use client";
import { createContext, useContext, type ReactNode } from "react";
export type PrintBrand={title:string;logo:string};
const Brand=createContext<PrintBrand|null>(null);
export function PrintBrandProvider({value,children}:{value:PrintBrand;children:ReactNode}){return <Brand.Provider value={value}>{children}</Brand.Provider>}
export function PrintBrandLogo(){const brand=useContext(Brand);return brand?.logo?<img className="print-brand-logo" src={brand.logo} alt={brand.title} loading="eager"/>:null}
export function PrintCenterTitle({fallback=""}:{fallback?:string}){const brand=useContext(Brand);return <>{brand?.title||fallback}</>}

export function PrintWatermark(){const brand=useContext(Brand);return brand?.logo?<img className="print-watermark" src={brand.logo} alt="" aria-hidden="true" loading="eager"/>:null}
