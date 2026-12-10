import { LogOut } from "lucide-react";
import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { seDeconnecter } from "@/app/actions/auth";
import { creerConcours } from "@/app/actions/concours";
import BoutonNouveauConcours from "./BoutonNouveauConcours";
import NomConcours from "./NomConcours";

const STATUTS: Record<string, string> = {
  brouillon: "Brouillon",
  publie: "Publié",
  rattrapage: "Rattrapage ouvert",
  clos: "Clos",
};

// Étiquette de statut aux couleurs de Hello Prépa
const COULEURS_STATUT: Record<string, string> = {
  brouillon: "bg-slate-100 text-slate-700",
  publie: "bg-jaune text-slate-900",
  rattrapage: "bg-jaune text-slate-900",
  clos: "bg-slate-900 text-white",
};

// Accueil équipe : liste des concours blancs
export default async function AccueilEquipe() {
  const session = await getSession();
  if (!session) redirect("/connexion");

  const concours = await pool.query(
    `SELECT c.id, c.nom, c.statut,
            (SELECT COUNT(*) FROM epreuves e WHERE e.concours_id = c.id) AS nb_epreuves,
            (SELECT COUNT(*) FROM inscriptions i WHERE i.concours_id = c.id) AS nb_inscrits
     FROM concours c ORDER BY c.cree_le DESC`
  );

  return (
    <main className="flex-1 bg-slate-100 p-6 text-slate-900">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex items-center justify-between">
          <h1 className="text-3xl font-extrabold tracking-tight">Espace équipe pédagogique</h1>
          <div className="flex gap-2">
            <form action={creerConcours}>
              <BoutonNouveauConcours />
            </form>
            <form action={seDeconnecter}>
              <button type="submit" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:border-slate-900"><LogOut className="size-4" />Se déconnecter</button>
            </form>
          </div>
        </header>

        <section className="overflow-hidden rounded-xl bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="p-3">Concours</th>
                <th className="p-3">Statut</th>
                <th className="p-3">Épreuves</th>
                <th className="p-3">Élèves inscrits</th>
              </tr>
            </thead>
            <tbody>
              {concours.rows.map((c) => (
                <tr key={c.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50">
                  <td className="p-3">
                    <NomConcours concoursId={c.id} nom={c.nom} modifiable={c.statut !== "clos"} />
                  </td>
                  <td className="p-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${COULEURS_STATUT[c.statut]}`}>{STATUTS[c.statut]}</span>
                  </td>
                  <td className="p-3">{c.nb_epreuves}</td>
                  <td className="p-3">{c.nb_inscrits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </main>
  );
}
