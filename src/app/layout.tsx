import type { ReactNode } from "react";
import { AuthBanner, LogoutButton } from "@/components/AuthNav";
import { NavLinks } from "@/components/NavLinks";
import "./globals.css";

export const metadata = { title: "Vendor Outstanding", other: { "color-scheme": "light" } };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthBanner />
        <nav>
          <strong>Vendor Outstanding</strong>
          <NavLinks />
          <span className="grow" />
          <LogoutButton />
        </nav>
        <main>{children}</main>
      </body>
    </html>
  );
}
