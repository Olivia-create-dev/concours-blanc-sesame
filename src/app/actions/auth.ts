"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { creerSession, supprimerSession } from "@/lib/session";

export type EtatConnexion = { erreur?: string } | undefined;

// Vérifie l'email et le mot de passe (équipe) ou le code (élève), puis ouvre la session
export async function seConnecter(_etat: EtatConnexion, formData: FormData): Promise<EtatConnexion> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const secret = String(formData.get("secret") ?? "").trim();
  if (!email || !secret) {
    return { erreur: "Renseignez votre email et votre mot de passe ou code." };
  }

  const res = await pool.query(
    "SELECT id, role, mot_de_passe_hash, code_acces_hash FROM users WHERE email = $1",
    [email]
  );
  const user = res.rows[0];

  // L'équipe a un mot de passe, l'élève un code d'accès
  const hash = user?.role === "admin" ? user.mot_de_passe_hash : user?.code_acces_hash;
  const valide = hash ? await bcrypt.compare(secret, hash) : false;

  // Même message dans tous les cas, pour ne pas révéler si l'email existe
  if (!valide) {
    return { erreur: "Email, mot de passe ou code incorrect." };
  }

  await creerSession({ userId: user.id, role: user.role });
  redirect(user.role === "admin" ? "/equipe" : "/eleve");
}

// Ferme la session et renvoie vers la connexion
export async function seDeconnecter() {
  await supprimerSession();
  redirect("/connexion");
}
