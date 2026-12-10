import { redirect } from "next/navigation";
import pool from "@/lib/db";
import { getSession } from "@/lib/session";
import { questionsEnEcart } from "@/lib/ecarts";
import EditionQuestions from "./EditionQuestions";
import FilAriane from "../../../../../FilAriane";

// Écran « Modifier les questions » d'une épreuve dont le sujet est validé
export default async function PageQuestions({ params }: { params: Promise<{ id: string; epreuveId: string }> }) {
  const session = await getSession();
  if (!session) redirect("/connexion");

  const { id, epreuveId } = await params;
  const epreuve = (await pool.query(
    `SELECT e.id, m.nom AS matiere, c.nom AS concours, c.statut, (SELECT COUNT(*) FROM copies cp WHERE cp.epreuve_id = e.id) AS nb_copies
     FROM epreuves e JOIN matieres m ON m.id = e.matiere_id JOIN concours c ON c.id = e.concours_id
     WHERE e.id = $1 AND e.concours_id = $2`,
    [Number(epreuveId), Number(id)]
  )).rows[0];
  if (!epreuve) redirect(`/equipe/concours/${id}`);

  const questions = (await pool.query(
    `SELECT numero, enonce, choix_a, choix_b, choix_c, choix_d, bonne_reponse, explication
     FROM questions WHERE epreuve_id = $1 ORDER BY numero`,
    [epreuve.id]
  )).rows;
  const verrouille = epreuve.statut === "clos" || Number(epreuve.nb_copies) > 0;
  const ecarts = await questionsEnEcart(epreuve.id);

  return (
    <main className="flex-1 bg-slate-100 p-6 text-slate-900">
      <div className="mx-auto max-w-4xl space-y-4">
        <FilAriane etapes={[
          { libelle: "Concours", href: "/equipe" },
          { libelle: epreuve.concours, href: `/equipe/concours/${id}` },
          { libelle: `Questions de ${epreuve.matiere}` },
        ]} />
        <h1 className="text-3xl font-extrabold tracking-tight">Questions de {epreuve.matiere}</h1>
        <p className="text-sm text-slate-500">
          {verrouille
            ? "Concours clos ou copies déjà rendues : les questions sont en lecture seule."
            : "Corrigez un énoncé ou un choix, puis enregistrez. Chaque modification est inscrite au journal."}
        </p>
        <EditionQuestions concoursId={Number(id)} epreuveId={epreuve.id} questions={questions} verrouille={verrouille} ecarts={ecarts} />
      </div>
    </main>
  );
}
