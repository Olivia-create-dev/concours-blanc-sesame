import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { seDeconnecter } from "@/app/actions/auth";

// Page d'accueil provisoire, pour tester la connexion
export default async function AccueilEquipe() {
  const session = await getSession();
  if (!session) redirect("/connexion");

  const res = await pool.query("SELECT prenom FROM users WHERE id = $1", [session.userId]);

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-8">
      <h1 className="text-2xl font-bold">Espace équipe pédagogique</h1>
      <p>Bonjour {res.rows[0]?.prenom}.</p>
      <form action={seDeconnecter}>
        <button type="submit" className="rounded-lg border px-4 py-2">Se déconnecter</button>
      </form>
    </main>
  );
}
