import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

export type Role = "admin" | "eleve";
export type Session = { userId: number; role: Role };

// Clé secrète qui signe le badge (dans .env.local)
const cle = new TextEncoder().encode(process.env.SESSION_SECRET);
const DUREE_MS = 12 * 60 * 60 * 1000; // 12 heures

// Vérifie le badge : renvoie null s'il est absent, falsifié ou expiré
export async function lireBadge(jeton: string | undefined): Promise<Session | null> {
  if (!jeton) return null;
  try {
    const { payload } = await jwtVerify(jeton, cle, { algorithms: ["HS256"] });
    return { userId: payload.userId as number, role: payload.role as Role };
  } catch {
    return null;
  }
}

// Crée le badge signé et le dépose dans un cookie
export async function creerSession(session: Session) {
  const jeton = await new SignJWT(session)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(cle);

  const cookieStore = await cookies();
  cookieStore.set("session", jeton, {
    httpOnly: true, // illisible par le JavaScript du navigateur
    secure: true,
    sameSite: "lax",
    path: "/",
    expires: new Date(Date.now() + DUREE_MS),
  });
}

// Lit la session de l'utilisateur connecté
export async function getSession() {
  const cookieStore = await cookies();
  return lireBadge(cookieStore.get("session")?.value);
}

// Déconnexion : supprime le badge
export async function supprimerSession() {
  const cookieStore = await cookies();
  cookieStore.delete("session");
}
