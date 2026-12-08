import { NextResponse, type NextRequest } from "next/server";
import { lireBadge } from "@/lib/session";

// Le portier : vérifie le badge avant d'afficher une page protégée
export async function proxy(request: NextRequest) {
  const session = await lireBadge(request.cookies.get("session")?.value);
  const chemin = request.nextUrl.pathname;
  const versConnexion = NextResponse.redirect(new URL("/connexion", request.url));

  // Espace équipe réservé à l'équipe, espace élève réservé aux élèves
  if (chemin.startsWith("/equipe") && session?.role !== "admin") return versConnexion;
  if (chemin.startsWith("/eleve") && session?.role !== "eleve") return versConnexion;

  // Déjà connecté : la page de connexion renvoie vers son espace
  if (chemin === "/connexion" && session) {
    return NextResponse.redirect(new URL(session.role === "admin" ? "/equipe" : "/eleve", request.url));
  }

  return NextResponse.next();
}

// Pages surveillées par le portier
export const config = {
  matcher: ["/equipe/:path*", "/eleve/:path*", "/connexion"],
};
