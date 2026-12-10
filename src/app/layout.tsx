import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

// Police proche de celle de Hello Prépa (Gilroy n'est pas disponible gratuitement)
const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Concours blanc SESAME | Hello Prépa",
  description: "Concours blanc SESAME en ligne : composition, correction et classement par école.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${jakarta.variable} h-full scroll-smooth antialiased`}>
      <body className="min-h-full flex flex-col">
        {/* Bandeau commun à toutes les pages */}
        <div className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-3">
            <span className="text-lg font-extrabold tracking-tight">
              Concours blanc <span className="surligne">SESAME</span>
            </span>
            <span className="text-sm font-medium text-slate-500">Hello Prépa</span>
          </div>
        </div>
        {children}
      </body>
    </html>
  );
}
