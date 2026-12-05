"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";
export type Entry={href:string;title:string};
export function Navigation({items}:{items:Entry[]}){const path=usePathname();return <>{items.map(i=><Link className={path===i.href?"workspace-link active":"workspace-link"} aria-current={path===i.href?"page":undefined} key={i.href} href={i.href}><span aria-hidden>◇</span>{i.title}</Link>)}</>}
